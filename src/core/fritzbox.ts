/**
 * Talks to the FRITZ!Box the way its own web interface "Fax senden" does
 * (fon_devices/fax_send.lua). There is no official fax API: neither TR-064 nor the REST API
 * offer a send action, and CAPI over TCP is off by default. The web interface route works on
 * current FRITZ!OS versions without changing anything on the box.
 *
 *   GET  /login_sid.lua?version=2                        challenge (PBKDF2, MD5 fallback)
 *   GET  /fon_devices/fax_send.lua?sid=…                 fax setup (sender numbers, phone book)
 *   POST /fon_devices/fax_send.lua  btn_send, dest_num   precheck, tells whether 2FA is needed
 *   POST /twofactor.lua  tfa_start / tfa_active / …     second factor (button or *1<code> on a phone)
 *   POST /cgi-bin/firmwarecfg  sid, NumDest, NumSrc, FaxUploadFile=base64(SFF)
 *   GET  /fon_devices/fax_send.lua?…&myXhr=1&query=refresh   transmission status
 *
 * Protocol details as documented by the MIT-licensed project fritzfax4u (docs/protocol.md),
 * measured on a FRITZ!Box 7590 with FRITZ!OS 8.25.
 */
import { createHash, pbkdf2Sync, randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { TLSSocket } from "node:tls";
import { validate } from "./sff";

export const ZERO_SID = "0000000000000000";
export const FAX_PAGE = "/fon_devices/fax_send.lua";
export const UPLOAD = "/cgi-bin/firmwarecfg";
export const TWOFACTOR = "/twofactor.lua";

export class BoxError extends Error {
  constructor(
    message: string,
    public code = "box",
  ) {
    super(message);
  }
}

export interface Response {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

export type Transport = (req: {
  method: "GET" | "POST";
  url: URL;
  headers: Record<string, string>;
  body?: Buffer;
}) => Promise<Response & { fingerprint?: string }>;

export interface BoxOptions {
  url: string;
  username?: string;
  password: string;
  /** SHA-256 fingerprint of the box certificate for https (trust on first use). */
  certFingerprint?: string;
  transport?: Transport;
  timeoutMs?: number;
}

export function challengeResponse(challenge: string, password: string): string {
  if (challenge.startsWith("2$")) {
    const [, it1, salt1, it2, salt2] = challenge.split("$");
    const h1 = pbkdf2Sync(Buffer.from(password, "utf8"), Buffer.from(salt1, "hex"), Number(it1), 32, "sha256");
    const h2 = pbkdf2Sync(h1, Buffer.from(salt2, "hex"), Number(it2), 32, "sha256");
    return `${salt2}$${h2.toString("hex")}`;
  }
  const text = [...`${challenge}-${password}`].map((c) => (c.charCodeAt(0) > 255 ? "." : c)).join("");
  return `${challenge}-${createHash("md5").update(Buffer.from(text, "utf16le")).digest("hex")}`;
}

export function normalizeUrl(given: string): string {
  const s = (given || "").trim() || "http://fritz.box";
  const u = new URL(s.includes("://") ? s : `http://${s}`);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BoxError(`Ungültige Adresse: ${given}`, "url");
  return `${u.protocol}//${u.host}`;
}

/** Strip spaces, dashes, slashes and brackets from a phone number; keep a leading +. */
export function cleanNumber(n: string): string {
  const t = n.trim();
  const digits = t.replace(/[^\d]/g, "");
  return t.startsWith("+") ? `+${digits}` : digits;
}

function xmlText(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
  return m ? m[1] : "";
}

function htmlUnescape(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export interface SenderNumber {
  value: string;
  label: string;
}

export interface PhonebookEntry {
  name: string;
  number: string;
}

export interface Phonebook {
  id: string;
  name: string;
  entries: PhonebookEntry[];
}

export interface FaxInfo {
  configured: boolean;
  senders: SenderNumber[];
  identifier: string;
  senderShort: string;
  senderLong: string;
  tfaNeeded: boolean;
  phonebooks: Phonebook[];
}

function jsString(page: string, name: string): string {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = page.match(new RegExp(`${esc}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!m) return "";
  try {
    return JSON.parse(`"${m[1]}"`);
  } catch {
    return m[1];
  }
}

function selectOptions(page: string, id: string): SenderNumber[] {
  const sel = page.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`));
  if (!sel) return [];
  return [...sel[1].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => ({
    value: htmlUnescape(m[1]),
    label: htmlUnescape(m[2]).trim() || htmlUnescape(m[1]),
  }));
}

function toEntries(list: unknown): PhonebookEntry[] {
  if (!Array.isArray(list)) return [];
  const out: PhonebookEntry[] = [];
  for (const e of list) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    const name = String(o.name ?? o.Name ?? o.realName ?? "");
    const number = String(o.number ?? o.num ?? o.Number ?? o.nr ?? "");
    if (number) out.push({ name: htmlUnescape(name), number });
  }
  return out;
}

export function parseFaxPage(page: string): FaxInfo {
  const mode = page.match(/var g_mode\s*=\s*"([^"]*)"/);
  if (!mode) {
    throw new BoxError(
      "Die Faxseite der FRITZ!Box sieht anders aus als erwartet (nicht angemeldet oder FRITZ!OS nicht unterstützt).",
      "protocol",
    );
  }
  const sender = page.match(/name="from1"[^>]*>([^<]*)<\/textarea>/);
  const tfa = page.match(/var tfaNeeded\s*=\s*(true|false)/);
  const books = selectOptions(page, "uiFonbooks").filter((b) => b.value !== "manu");
  let pbe: unknown = {};
  const pbeMatch = page.match(/var g_pbe\s*=\s*(.*?);\s*\n/);
  if (pbeMatch) {
    try {
      pbe = JSON.parse(pbeMatch[1]);
    } catch {
      pbe = {};
    }
  }
  const phonebooks: Phonebook[] = [];
  if (pbe && typeof pbe === "object" && !Array.isArray(pbe)) {
    for (const [id, list] of Object.entries(pbe as Record<string, unknown>)) {
      const name = books.find((b) => b.value === id)?.label ?? `Telefonbuch ${id}`;
      phonebooks.push({ id, name, entries: toEntries(list) });
    }
  } else if (Array.isArray(pbe)) {
    phonebooks.push({ id: "0", name: books[0]?.label ?? "Telefonbuch", entries: toEntries(pbe) });
  }
  return {
    configured: mode[1] === "fax_write" || mode[1] === "fax_progress",
    senders: selectOptions(page, "uiViewFromNum"),
    identifier: jsString(page, "data.identifier"),
    senderShort: jsString(page, "data.send_short"),
    senderLong: sender ? htmlUnescape(sender[1]) : "",
    tfaNeeded: tfa?.[1] === "true",
    phonebooks,
  };
}

/** null if the box accepted the upload, else the status text it reported. */
export function parseUploadAnswer(page: string): string | null {
  if (/name="progress"/.test(page)) return null;
  const text = page.replace(/<[^>]+>/g, " ");
  const found = [...text.matchAll(/\(([^()]*)\)/g)]
    .map((m) => m[1].trim())
    .filter((s) => s && !s.includes("postUpload"));
  return found.length ? htmlUnescape(found[found.length - 1]) : "unbekannter Fehler";
}

export const STATUS_TEXT: Record<number, string> = {
  [-1]: "nicht verfügbar",
  0: "nicht verfügbar",
  1: "fertig",
  2: "wird vorbereitet",
  3: "wählt",
  4: "überträgt",
  5: "fertig",
};

export interface FaxStatus {
  status: number;
  statusText: string;
  progress: number;
  reason: number;
}

export const isActive = (s: number) => s === 2 || s === 3 || s === 4;
export const isFinished = (s: number) => s === 1 || s === 5;

export interface TwoFactorChallenge {
  methods: string[];
  code: string | null;
  totpAvailable: boolean;
}

export function multipart(fields: [string, string][]): { body: Buffer; contentType: string } {
  const boundary = `----pdf2fax${randomUUID().replace(/-/g, "")}`;
  const parts: Buffer[] = [];
  for (const [name, value] of fields) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n`));
    parts.push(Buffer.from(value, "utf8"));
    parts.push(Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

export function nodeTransport(timeoutMs = 30000): Transport {
  return ({ method, url, headers, body }) =>
    new Promise((resolve, reject) => {
      const mod = url.protocol === "https:" ? https : http;
      const req = mod.request(
        url,
        {
          method,
          headers: { ...headers, ...(body ? { "Content-Length": String(body.length) } : {}) },
          timeout: timeoutMs,
          // the box uses a self-signed certificate; it is pinned by fingerprint instead (see BoxClient)
          ...(url.protocol === "https:" ? { rejectUnauthorized: false } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          let fingerprint: string | undefined;
          const sock = res.socket as TLSSocket;
          if (typeof sock.getPeerCertificate === "function") {
            fingerprint = sock.getPeerCertificate()?.fingerprint256;
          }
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            const h: Record<string, string> = {};
            for (const [k, v] of Object.entries(res.headers)) h[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : (v ?? "");
            resolve({ status: res.statusCode ?? 0, headers: h, body: Buffer.concat(chunks), fingerprint });
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error("Zeitüberschreitung")));
      req.on("error", (e) => reject(new BoxError(`FRITZ!Box nicht erreichbar (${url.host}): ${e.message}`, "connect")));
      if (body) req.write(body);
      req.end();
    });
}

export class BoxClient {
  readonly baseUrl: string;
  username: string;
  private password: string;
  private transport: Transport;
  sid: string | null = null;
  certFingerprint?: string;
  /** Fingerprint seen on the last https request (for trust on first use). */
  seenFingerprint?: string;

  constructor(opts: BoxOptions) {
    this.baseUrl = normalizeUrl(opts.url);
    this.username = opts.username ?? "";
    this.password = opts.password;
    this.certFingerprint = opts.certFingerprint;
    this.transport = opts.transport ?? nodeTransport(opts.timeoutMs);
  }

  async raw(
    method: "GET" | "POST",
    path: string,
    opts: { params?: Record<string, string>; form?: Record<string, string>; multipart?: [string, string][] } = {},
  ): Promise<Response> {
    const url = new URL(path, this.baseUrl);
    for (const [k, v] of Object.entries(opts.params ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { Accept: "*/*" };
    let body: Buffer | undefined;
    if (opts.multipart) {
      const mp = multipart(opts.multipart);
      body = mp.body;
      headers["Content-Type"] = mp.contentType;
    } else if (opts.form) {
      body = Buffer.from(new URLSearchParams(opts.form).toString());
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
    const res = await this.transport({ method, url, headers, body });
    if (url.protocol === "https:" && res.fingerprint) {
      this.seenFingerprint = res.fingerprint;
      if (this.certFingerprint && res.fingerprint !== this.certFingerprint) {
        throw new BoxError(
          `Das Zertifikat der FRITZ!Box hat sich geändert (${res.fingerprint}). Bitte in den Einstellungen neu bestätigen.`,
          "cert",
        );
      }
    }
    return res;
  }

  async login(): Promise<string> {
    const first = (await this.raw("GET", "/login_sid.lua", { params: { version: "2" } })).body.toString();
    const block = Number(xmlText(first, "BlockTime") || 0);
    if (block > 0) throw new BoxError(`Die FRITZ!Box sperrt Anmeldungen noch ${block} Sekunden.`, "blocked");
    if (!this.username) {
      const last = first.match(/<User last="1">([^<]*)<\/User>/);
      const any = first.match(/<User[^>]*>([^<]*)<\/User>/);
      this.username = last?.[1] ?? any?.[1] ?? "";
    }
    const response = challengeResponse(xmlText(first, "Challenge"), this.password);
    const second = (
      await this.raw("POST", "/login_sid.lua", {
        params: { version: "2" },
        form: { username: this.username, response },
      })
    ).body.toString();
    const sid = xmlText(second, "SID") || ZERO_SID;
    if (sid === ZERO_SID) {
      const wait = Number(xmlText(second, "BlockTime") || 0);
      throw new BoxError(
        `Anmeldung fehlgeschlagen. Benutzername oder Kennwort falsch${wait ? ` (nächster Versuch in ${wait} s)` : ""}.`,
        "login",
      );
    }
    this.sid = sid;
    return sid;
  }

  async logout(): Promise<void> {
    if (!this.sid) return;
    try {
      await this.raw("GET", "/login_sid.lua", { params: { version: "2", logout: "1", sid: this.sid } });
    } catch {
      /* ignore */
    }
    this.sid = null;
  }

  private static isLoginRedirect(r: Response): boolean {
    return [301, 302, 303].includes(r.status) && ["/", "/index.lua"].includes(r.headers["location"] ?? "");
  }

  private async withSession(send: (sid: string) => Promise<Response>): Promise<Response> {
    if (!this.sid) await this.login();
    let res = await send(this.sid!);
    if (BoxClient.isLoginRedirect(res)) {
      await this.login();
      res = await send(this.sid!);
      if (BoxClient.isLoginRedirect(res)) throw new BoxError("Die FRITZ!Box lehnt die Sitzung ab.", "session");
    }
    return res;
  }

  get(path: string, params: Record<string, string> = {}) {
    return this.withSession((sid) => this.raw("GET", path, { params: { sid, ...params } }));
  }

  post(path: string, form: Record<string, string> = {}) {
    return this.withSession((sid) => this.raw("POST", path, { form: { sid, ...form } }));
  }

  postMultipart(path: string, fields: [string, string][]) {
    return this.withSession((sid) => this.raw("POST", path, { multipart: [["sid", sid], ...fields] }));
  }

  private static json(r: Response): any {
    try {
      return JSON.parse(r.body.toString());
    } catch {
      throw new BoxError(`Unerwartete Antwort der FRITZ!Box: ${r.body.toString().slice(0, 200)}`, "protocol");
    }
  }

  // --- fax ---------------------------------------------------------------------------

  async faxInfo(): Promise<FaxInfo> {
    const r = await this.get(FAX_PAGE);
    if (r.status !== 200) throw new BoxError(`Faxseite antwortet mit HTTP ${r.status}.`, "protocol");
    return parseFaxPage(r.body.toString());
  }

  /** Validate destination on the box. Returns true if the box wants a second factor. */
  async precheck(dest: string, senderName: string): Promise<boolean> {
    const a = BoxClient.json(await this.post(FAX_PAGE, { btn_send: "", dest_num: dest, from1: senderName }));
    const d = a?.data ?? {};
    if (d.btn_send === "valerror") {
      const alert = d.valerror?.alert || "Die FRITZ!Box hat die Eingaben abgelehnt.";
      throw new BoxError(htmlUnescape(String(alert)), "validation");
    }
    if (d.btn_send !== "ok") throw new BoxError(`Unerwartete Antwort: ${JSON.stringify(a)}`, "protocol");
    return Boolean(d.needs2FA);
  }

  async status(): Promise<FaxStatus> {
    const d = BoxClient.json(await this.get(FAX_PAGE, { no_sidrenew: "1", myXhr: "1", query: "refresh" })) ?? {};
    const status = Number(d.status ?? -1);
    return {
      status,
      statusText: STATUS_TEXT[status] ?? String(d.status_text ?? "?"),
      progress: Number(d.progress ?? 0),
      reason: Number(d.reason ?? 0),
    };
  }

  async upload(sff: Uint8Array, dest: string, src: string): Promise<void> {
    // The box does not check the document before it dials, so check it here.
    validate(sff);
    const r = await this.postMultipart(UPLOAD, [
      ["NumDest", dest],
      ["NumSrc", src],
      ["FaxUploadFile", Buffer.from(sff).toString("base64")],
    ]);
    if (r.status !== 200) throw new BoxError(`Upload antwortet mit HTTP ${r.status}.`, "protocol");
    const problem = parseUploadAnswer(r.body.toString());
    if (problem === null) return;
    if (problem.includes("bestätigt")) throw new BoxError(problem, "2fa");
    throw new BoxError(`Die FRITZ!Box hat das Fax abgelehnt: ${problem}`, "rejected");
  }

  // --- second factor -------------------------------------------------------------------

  async tfaStart(): Promise<TwoFactorChallenge> {
    const a = BoxClient.json(await this.post(TWOFACTOR, { tfa_start: "" }));
    const state = String(a?.state ?? "");
    if (state.startsWith("starterror")) {
      const code = state.split(";")[1];
      const msg =
        code === "91"
          ? "Eine andere Sitzung bestätigt gerade eine Aktion."
          : code === "92"
            ? "Zu viele Versuche, die FRITZ!Box sperrt die Bestätigung vorerst."
            : `Bestätigung konnte nicht gestartet werden (Fehler ${code}).`;
      throw new BoxError(msg, "2fa");
    }
    const [methods, code] = state.split(";");
    const ga = a?.googleauth ?? {};
    return {
      methods: (methods ?? "").split(",").filter(Boolean),
      code: code || null,
      totpAvailable: Boolean(ga.isAvailable && ga.isConfigured),
    };
  }

  async tfaPoll(): Promise<{ done: boolean; active: boolean }> {
    const a = BoxClient.json(await this.post(TWOFACTOR, { tfa_active: "" }));
    return { done: Boolean(a?.done), active: Boolean(a?.active) };
  }

  async tfaTotp(code: string): Promise<boolean> {
    return BoxClient.json(await this.post(TWOFACTOR, { tfa_googleauth: code }))?.err === 0;
  }

  async tfaCancel(): Promise<void> {
    await this.post(TWOFACTOR, { tfa_cancel: "" });
  }
}

export type SendEvent =
  | { type: "step"; text: string }
  | { type: "twofactor"; challenge: TwoFactorChallenge }
  | { type: "status"; status: FaxStatus }
  | { type: "done"; status: FaxStatus };

export interface SendJob {
  dest: string;
  src: string;
  senderName: string;
  sff: Uint8Array;
  pages: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Send a fax: precheck, optional second factor, upload, then follow the transmission.
 * `progress` from the box jumps to 100 at once, so the watchdog budgets time per page.
 */
export async function sendFax(
  box: BoxClient,
  job: SendJob,
  onEvent: (e: SendEvent) => void,
  opts: { signal?: AbortSignal; pollMs?: number; tfaTimeoutMs?: number; startTimeoutMs?: number } = {},
): Promise<FaxStatus> {
  const pollMs = opts.pollMs ?? 1500;
  const aborted = () => opts.signal?.aborted;
  const dest = cleanNumber(job.dest);
  if (!dest) throw new BoxError("Bitte eine Faxnummer angeben.", "validation");

  onEvent({ type: "step", text: "Prüfe Verbindung zur FRITZ!Box …" });
  const before = await box.status();
  if (isActive(before.status)) throw new BoxError("Die FRITZ!Box sendet gerade schon ein Fax.", "busy");

  onEvent({ type: "step", text: "Prüfe Faxnummer …" });
  const needs2fa = await box.precheck(dest, job.senderName);
  if (needs2fa) {
    const challenge = await box.tfaStart();
    onEvent({ type: "twofactor", challenge });
    const deadline = Date.now() + (opts.tfaTimeoutMs ?? 180000);
    for (;;) {
      if (aborted()) {
        await box.tfaCancel().catch(() => undefined);
        throw new BoxError("Abgebrochen.", "cancelled");
      }
      const p = await box.tfaPoll();
      if (p.done) {
        if (!p.active) throw new BoxError("Die FRITZ!Box hat die Bestätigung abgelehnt.", "2fa");
        break;
      }
      if (Date.now() > deadline) {
        await box.tfaCancel().catch(() => undefined);
        throw new BoxError("Die Bestätigung an der FRITZ!Box kam nicht rechtzeitig.", "2fa");
      }
      await sleep(1000);
    }
  }

  if (aborted()) throw new BoxError("Abgebrochen.", "cancelled");
  onEvent({ type: "step", text: `Übertrage ${job.pages} Seite(n) an die FRITZ!Box …` });
  await box.upload(job.sff, dest, job.src);

  onEvent({ type: "step", text: "Fax wird gesendet …" });
  const start = Date.now();
  const startTimeout = opts.startTimeoutMs ?? 60000;
  // about 30 s per page plus dialing; the box ends a stuck call by itself after several minutes
  const budget = 120000 + job.pages * 60000 + 900000;
  let seenActive = false;
  for (;;) {
    const st = await box.status();
    onEvent({ type: "status", status: st });
    if (isActive(st.status)) seenActive = true;
    else if (seenActive && isFinished(st.status)) {
      if (st.reason) {
        throw new BoxError(
          `Fax nicht zugestellt (Fehlercode 0x${st.reason.toString(16).toUpperCase().padStart(4, "0")}).`,
          "failed",
        );
      }
      onEvent({ type: "done", status: st });
      return st;
    } else if (seenActive) throw new BoxError("Faxversand auf der FRITZ!Box nicht verfügbar.", "failed");
    const elapsed = Date.now() - start;
    if (!seenActive && elapsed > startTimeout) throw new BoxError("Die FRITZ!Box hat den Versand nicht begonnen.", "failed");
    if (elapsed > budget) {
      throw new BoxError("Kein Ergebnis von der FRITZ!Box. Bitte im Faxjournal der Box nachsehen.", "unknown");
    }
    if (aborted()) {
      throw new BoxError("Nicht mehr beobachtet. Die FRITZ!Box sendet das Fax eventuell trotzdem.", "cancelled");
    }
    await sleep(pollMs);
  }
}

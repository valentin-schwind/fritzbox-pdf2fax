/**
 * A tiny fake FRITZ!Box for tests and demos. It speaks the parts of the web interface
 * protocol that the app uses (login, fax page, precheck, 2FA, upload, status).
 */
import { pbkdf2Sync } from "node:crypto";
import http from "node:http";
import { AddressInfo } from "node:net";
import { decodePages } from "../src/core/sff";

export interface MockOptions {
  password?: string;
  needs2FA?: boolean;
  /** Reason code reported when the transmission ends (0 = success). */
  reason?: number;
  /** Polls per status phase. */
  pollsPerPhase?: number;
}

export interface MockBox {
  url: string;
  uploads: { dest: string; src: string; pages: number; sff: Buffer }[];
  prechecks: { dest: string; from: string }[];
  close(): Promise<void>;
}

const SALT1 = "a1b2c3d4e5f60708";
const SALT2 = "0f1e2d3c4b5a6978";
const IT1 = 10;
const IT2 = 20;

function parseMultipart(body: Buffer, contentType: string): Record<string, string> {
  const boundary = contentType.split("boundary=")[1];
  const out: Record<string, string> = {};
  for (const part of body.toString("utf8").split(`--${boundary}`)) {
    const m = part.match(/name="([^"]+)"\r\n\r\n([\s\S]*)\r\n$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function faxPageHtml(): string {
  return `<!DOCTYPE html><html><body>
<script>
var g_mode="fax_write";
var tfaNeeded = false;
var g_pbe={"0":[{"name":"Praxis Dr. Muster","number":"030 1234567"},{"name":"Finanzamt Mitte","number":"030 9024 0"}]};
data.identifier = "+49 30 87654321";
data.send_short = "Vali";
</script>
<select id="uiFonbooks" name="fonbook"><option value="manu">Manuelle Eingabe</option><option value="0">Telefonbuch</option></select>
<select id="uiViewFromNum" name="src_num"><option value="87654321">87654321 (Fax)</option><option value="87654322">87654322</option></select>
<textarea id="uiFrom" name="from1">Vali Beispiel
Musterstra&#223;e 1
10115 Berlin</textarea>
</body></html>`;
}

export async function startMockBox(opts: MockOptions = {}): Promise<MockBox> {
  const password = opts.password ?? "geheim";
  const perPhase = opts.pollsPerPhase ?? 2;
  const sid = "1234567890abcdef";
  const expected =
    SALT2 +
    "$" +
    pbkdf2Sync(pbkdf2Sync(password, Buffer.from(SALT1, "hex"), IT1, 32, "sha256"), Buffer.from(SALT2, "hex"), IT2, 32, "sha256").toString("hex");
  const uploads: MockBox["uploads"] = [];
  const prechecks: MockBox["prechecks"] = [];
  let tfaPending = false;
  let tfaPolls = 0;
  let tfaConfirmed = false;
  let phase: number[] = [];
  let lastStatus = 1;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://box");
      const body = Buffer.concat(chunks);
      const ctype = req.headers["content-type"] ?? "";
      const form: Record<string, string> = ctype.startsWith("multipart/")
        ? parseMultipart(body, ctype)
        : Object.fromEntries(new URLSearchParams(body.toString()));
      const reqSid = form.sid ?? url.searchParams.get("sid");
      const json = (o: unknown) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(o));
      };

      if (url.pathname === "/login_sid.lua") {
        res.setHeader("Content-Type", "text/xml");
        const ok = form.response === expected;
        const s = req.method === "POST" ? (ok ? sid : "0000000000000000") : "0000000000000000";
        res.end(
          `<?xml version="1.0" encoding="utf-8"?><SessionInfo><SID>${s}</SID><Challenge>2$${IT1}$${SALT1}$${IT2}$${SALT2}</Challenge><BlockTime>0</BlockTime><Users><User last="1">fritz1234</User></Users></SessionInfo>`,
        );
        return;
      }
      if (reqSid !== sid) {
        res.statusCode = url.pathname.startsWith("/cgi-bin") ? 302 : 303;
        res.setHeader("Location", url.pathname.startsWith("/cgi-bin") ? "/index.lua" : "/");
        res.end();
        return;
      }
      if (url.pathname === "/fon_devices/fax_send.lua") {
        if (req.method === "GET" && url.searchParams.get("query") === "refresh") {
          const st = phase.length ? phase.shift()! : lastStatus;
          lastStatus = st;
          const texts: Record<number, string> = { 1: "FAXSEND_READY", 3: "FAXSEND_CONNECTING", 4: "FAXSEND_CONNECTED" };
          return json({ status: st, status_text: texts[st], progress: st === 4 ? 100 : 0, reason: st === 1 && uploads.length ? (opts.reason ?? 0) : 0 });
        }
        if (req.method === "POST" && "btn_send" in form) {
          prechecks.push({ dest: form.dest_num, from: form.from1 });
          if (!/^\+?\d{3,}$/.test(form.dest_num ?? "")) {
            return json({ data: { btn_send: "valerror", valerror: { tomark: ["dest_num"], alert: "Ungültige Faxnummer" } } });
          }
          if (opts.needs2FA) tfaPending = true;
          return json({ data: { needs2FA: Boolean(opts.needs2FA), btn_send: "ok" } });
        }
        res.setHeader("Content-Type", "text/html");
        res.end(faxPageHtml());
        return;
      }
      if (url.pathname === "/twofactor.lua") {
        if ("tfa_start" in form) return json({ state: "button,dtmf;4711", googleauth: { isAvailable: false } });
        if ("tfa_active" in form) {
          tfaPolls++;
          if (tfaPolls >= 2) {
            tfaConfirmed = true;
            tfaPending = false;
            return json({ done: true, active: true });
          }
          return json({ done: false, active: true });
        }
        if ("tfa_cancel" in form) return json({});
      }
      if (url.pathname === "/cgi-bin/firmwarecfg") {
        res.setHeader("Content-Type", "text/html");
        if (opts.needs2FA && (tfaPending || !tfaConfirmed)) {
          res.end("<html><body><p>Fehler (Die Ausführung muss zusätzlich bestätigt werden.)</p></body></html>");
          return;
        }
        const sff = Buffer.from(form.FaxUploadFile ?? "", "base64");
        let pages = 0;
        try {
          pages = decodePages(new Uint8Array(sff)).length;
        } catch {
          res.end("<html><body><p>Fehler (Ungültige Datei)</p></body></html>");
          return;
        }
        uploads.push({ dest: form.NumDest, src: form.NumSrc, pages, sff });
        tfaConfirmed = false;
        phase = [...Array(perPhase).fill(3), ...Array(perPhase).fill(4), 1];
        res.end('<html><body><form><input type="hidden" name="progress" value="1"></form></body></html>');
        return;
      }
      res.statusCode = 404;
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    uploads,
    prechecks,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

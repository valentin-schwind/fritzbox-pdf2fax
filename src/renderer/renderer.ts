import * as pdfjs from "pdfjs-dist";
import { getLocale, LANGUAGE_NAMES, Locale, Messages, msg, setLocale, toLocale } from "../core/i18n";
import { bilevelToRgba, linesForPage, RasterMode, toBilevel } from "../core/raster";
import { A4_LINES, BilevelPage, LINE_WIDTH } from "../core/sff";

pdfjs.GlobalWorkerOptions.workerSrc = "./pdf.worker.mjs";

// ---------------------------------------------------------------- types / bridge

interface Sender { value: string; label: string }
interface Entry { name: string; number: string }
interface Book { id: string; name: string; entries: Entry[] }
interface FaxInfo { configured: boolean; senders: Sender[]; senderLong: string; senderShort: string; phonebooks: Book[] }
interface Result { ok: boolean; code?: string; message?: string; fingerprint?: string; info?: FaxInfo; username?: string }
interface FaxStatus { status: number; statusText: string; progress: number; reason: number }
type SendEvent =
  | { type: "step"; text: string }
  | { type: "twofactor"; challenge: { methods: string[]; code: string | null; totpAvailable: boolean } }
  | { type: "status"; status: FaxStatus }
  | { type: "done"; status: FaxStatus };

declare global {
  interface Window {
    fax: {
      getSettings(): Promise<any>;
      saveSettings(p: unknown): Promise<boolean>;
      connect(o?: unknown): Promise<Result>;
      openPdf(): Promise<{ name: string; data: Uint8Array } | null>;
      send(job: unknown): Promise<Result>;
      cancel(): Promise<boolean>;
      submitTotp(code: string): Promise<boolean>;
      onEvent(cb: (e: SendEvent) => void): () => void;
    };
  }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = {
  phonebook: $<HTMLSelectElement>("phonebook"),
  to: $<HTMLInputElement>("to"),
  toList: $<HTMLDataListElement>("toList"),
  number: $<HTMLInputElement>("faxnumber"),
  sender: $<HTMLTextAreaElement>("sender"),
  sendWith: $<HTMLSelectElement>("sendWith"),
  date: $<HTMLInputElement>("date"),
  subject: $<HTMLInputElement>("subject"),
  text: $<HTMLTextAreaElement>("text"),
  cover: $<HTMLInputElement>("cover"),
  mode: $<HTMLSelectElement>("mode"),
  send: $<HTMLButtonElement>("btnSend"),
  summary: $("summary"),
  drop: $("dropzone"),
  pick: $("pick"),
  files: $("files"),
  pages: $("pages"),
  viewOrig: $<HTMLButtonElement>("viewOrig"),
  viewFax: $<HTMLButtonElement>("viewFax"),
  connDot: $("connDot"),
  connText: $("connText"),
  settings: $<HTMLDialogElement>("settings"),
  setLang: $<HTMLSelectElement>("setLang"),
  setUrl: $<HTMLInputElement>("setUrl"),
  setUser: $<HTMLInputElement>("setUser"),
  setPass: $<HTMLInputElement>("setPass"),
  setMsg: $("setMsg"),
  certBox: $("certBox"),
  certFp: $("certFp"),
  certOk: $<HTMLInputElement>("certOk"),
  btnConnect: $<HTMLButtonElement>("btnConnect"),
  progress: $<HTMLDialogElement>("progress"),
  progTitle: $("progTitle"),
  progSteps: $("progSteps"),
  progBar: $("progBar"),
  progMsg: $("progMsg"),
  progCancel: $<HTMLButtonElement>("progCancel"),
  progClose: $<HTMLButtonElement>("progClose"),
  tfa: $("tfa"),
  tfaText: $("tfaText"),
  tfaTotp: $("tfaTotp"),
  tfaCode: $<HTMLInputElement>("tfaCode"),
  tfaSubmit: $<HTMLButtonElement>("tfaSubmit"),
  lightbox: $("lightbox"),
  lightboxImg: $<HTMLImageElement>("lightboxImg"),
};

// ---------------------------------------------------------------- state

interface SourcePage {
  /** Page drawn at fax resolution (1728 px wide, fine lines). */
  canvas: HTMLCanvasElement;
  thumb: string;
  faxThumb: Partial<Record<RasterMode, string>>;
  bilevel: Partial<Record<RasterMode, BilevelPage>>;
}
interface Doc { id: number; name: string; pages: SourcePage[] }

let docs: Doc[] = [];
let nextId = 1;
let info: FaxInfo | null = null;
let connected = false;
/** Connection state as a function, so that it can be shown again in another language. */
let connText = () => msg().notConnected;
let view: "orig" | "fax" = "orig";
let pendingFingerprint: string | null = null;

// ---------------------------------------------------------------- language

/** Keys of plain texts (not the ones that take parameters). */
type TextKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages];

/** Fill in all elements marked with data-i18n (text), data-i18n-placeholder or data-i18n-alt. */
function translateDom() {
  document.documentElement.lang = getLocale();
  document.title = msg().appTitle;
  const m = msg();
  for (const e of document.querySelectorAll<HTMLElement>("[data-i18n]")) e.textContent = m[e.dataset.i18n as TextKey];
  for (const e of document.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]")) e.placeholder = m[e.dataset.i18nPlaceholder as TextKey];
  for (const e of document.querySelectorAll<HTMLImageElement>("[data-i18n-alt]")) e.alt = m[e.dataset.i18nAlt as TextKey];
}

/** An option whose text follows the language. */
function textOption(key: TextKey, value: string): HTMLOptionElement {
  const o = new Option(msg()[key], value);
  o.dataset.i18n = key;
  return o;
}

// ---------------------------------------------------------------- helpers

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function thumbOf(canvas: HTMLCanvasElement, width = 360): string {
  // fine mode lines are 7.7/mm but pixels across are 8.23/mm: stretch back for a true-to-scale preview
  const h = Math.round(((width * canvas.height) / canvas.width) * (LINE_WIDTH / 210 / 7.7));
  const t = newCanvas(width, h);
  const ctx = t.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, width, h);
  return t.toDataURL("image/png");
}

function bilevelOf(p: SourcePage, mode: RasterMode): BilevelPage {
  let b = p.bilevel[mode];
  if (!b) {
    const img = p.canvas.getContext("2d")!.getImageData(0, 0, p.canvas.width, p.canvas.height);
    b = toBilevel(img.data, p.canvas.height, mode);
    p.bilevel[mode] = b;
  }
  return b;
}

function bilevelCanvas(b: BilevelPage): HTMLCanvasElement {
  const c = newCanvas(LINE_WIDTH, b.height);
  c.getContext("2d")!.putImageData(new ImageData(bilevelToRgba(b) as Uint8ClampedArray<ArrayBuffer>, LINE_WIDTH, b.height), 0, 0);
  return c;
}

function faxThumbOf(p: SourcePage, mode: RasterMode): string {
  if (!p.faxThumb[mode]) p.faxThumb[mode] = thumbOf(bilevelCanvas(bilevelOf(p, mode)));
  return p.faxThumb[mode]!;
}

/** Draw `source` (any size) onto a white fax page of `lines` lines, fitted and centered. */
function toFaxCanvas(source: CanvasImageSource, sw: number, sh: number, lines: number): HTMLCanvasElement {
  const c = newCanvas(LINE_WIDTH, lines);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  // target box in "square" units: 1728 px wide, lines * (8.23/7.7) tall
  const yScale = 7.7 / (LINE_WIDTH / 210);
  const boxH = lines / yScale;
  const s = Math.min(LINE_WIDTH / sw, boxH / sh);
  const w = sw * s;
  const h = sh * s;
  ctx.drawImage(source, (LINE_WIDTH - w) / 2, ((boxH - h) / 2) * yScale, w, h * yScale);
  return c;
}

const fmtDate = (d = new Date()) =>
  d.toLocaleString(msg().dateLocale, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

// ---------------------------------------------------------------- loading documents

async function loadPdf(name: string, data: Uint8Array): Promise<Doc> {
  const task = pdfjs.getDocument({ data });
  const pdf = await task.promise;
  const pages: SourcePage[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const lines = linesForPage(base.width, base.height);
    const scale = LINE_WIDTH / base.width;
    const vp = page.getViewport({ scale });
    const square = newCanvas(Math.round(vp.width), Math.round(vp.height));
    const sctx = square.getContext("2d")!;
    sctx.fillStyle = "#fff";
    sctx.fillRect(0, 0, square.width, square.height);
    await page.render({ canvas: square, canvasContext: sctx, viewport: vp }).promise;
    const canvas = toFaxCanvas(square, square.width, square.height, lines);
    pages.push({ canvas, thumb: thumbOf(canvas), faxThumb: {}, bilevel: {} });
    page.cleanup();
  }
  await task.destroy();
  return { id: nextId++, name, pages };
}

async function loadImage(name: string, file: Blob): Promise<Doc> {
  const bmp = await createImageBitmap(file);
  const canvas = toFaxCanvas(bmp, bmp.width, bmp.height, A4_LINES);
  bmp.close();
  return { id: nextId++, name, pages: [{ canvas, thumb: thumbOf(canvas), faxThumb: {}, bilevel: {} }] };
}

async function addFiles(files: { name: string; type: string; blob: Blob }[]) {
  for (const f of files) {
    const lower = f.name.toLowerCase();
    try {
      setSummary(msg().loading(f.name));
      if (f.type === "application/pdf" || lower.endsWith(".pdf")) {
        docs.push(await loadPdf(f.name, new Uint8Array(await f.blob.arrayBuffer())));
      } else if (/^image\/(png|jpeg|gif|webp|bmp)$/.test(f.type) || /\.(png|jpe?g|gif|webp|bmp)$/.test(lower)) {
        docs.push(await loadImage(f.name, f.blob));
      } else {
        alertMsg(msg().unsupportedFile(f.name));
      }
    } catch (e) {
      alertMsg(msg().openFailed(f.name, (e as Error).message));
    }
  }
  render();
}

function alertMsg(text: string) {
  el.summary.textContent = text;
  el.summary.classList.add("err");
  setTimeout(() => el.summary.classList.remove("err"), 4000);
}

function setSummary(text: string) {
  el.summary.textContent = text;
}

// ---------------------------------------------------------------- cover page

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    if (!para.trim()) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width <= maxWidth || !line) line = t;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

function hasCover(): boolean {
  const any = el.subject.value.trim() || el.text.value.trim();
  return (el.cover.checked && Boolean(any)) || docs.length === 0;
}

function totalPages(): number {
  return docs.reduce((n, d) => n + d.pages.length, 0) + (hasCover() ? 1 : 0);
}

/** Render the cover page (like the box's own "Fax senden" page does with subject and text). */
function coverCanvas(): HTMLCanvasElement {
  const yScale = 7.7 / (LINE_WIDTH / 210); // draw in square units, squeeze to fine lines
  const sq = newCanvas(LINE_WIDTH, Math.round(A4_LINES / yScale));
  const ctx = sq.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, sq.width, sq.height);
  ctx.fillStyle = "#000";
  const m = 150;
  const font = "'Helvetica Neue', Arial, 'Liberation Sans', sans-serif";
  let y = 190;
  ctx.font = `bold 92px ${font}`;
  ctx.fillText(msg().coverTitle, m, y);
  y += 40;
  ctx.fillRect(m, y, LINE_WIDTH - 2 * m, 5);
  y += 80;

  const src = el.sendWith.selectedOptions[0]?.textContent?.trim() ?? "";
  const senderLines = el.sender.value.trim().split(/\r?\n/).filter(Boolean);
  const rows: [string, string][] = [
    [msg().coverTo, el.to.value.trim()],
    [msg().coverNumber, el.number.value.trim()],
    ...senderLines.map((l, i): [string, string] => [i === 0 ? msg().coverFrom : "", l]),
    [msg().coverSenderFax, el.sendWith.value ? src : ""],
    [msg().coverDate, fmtDate()],
    [msg().coverPages, msg().coverPageCount(totalPages())],
  ];
  for (const [k, v] of rows) {
    if (!v) continue;
    ctx.font = `bold 38px ${font}`;
    ctx.fillText(k, m, y);
    ctx.font = `38px ${font}`;
    ctx.fillText(v, m + 330, y);
    y += 58;
  }
  y += 20;
  ctx.fillRect(m, y, LINE_WIDTH - 2 * m, 2);
  y += 100;
  if (el.subject.value.trim()) {
    ctx.font = `bold 48px ${font}`;
    for (const line of wrap(ctx, el.subject.value.trim(), LINE_WIDTH - 2 * m)) {
      ctx.fillText(line, m, y);
      y += 64;
    }
    y += 30;
  }
  ctx.font = `40px ${font}`;
  for (const line of wrap(ctx, el.text.value, LINE_WIDTH - 2 * m)) {
    if (y > sq.height - 120) break;
    ctx.fillText(line, m, y);
    y += 56;
  }
  const out = newCanvas(LINE_WIDTH, A4_LINES);
  const octx = out.getContext("2d")!;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(sq, 0, 0, LINE_WIDTH, A4_LINES);
  return out;
}

// ---------------------------------------------------------------- rendering the preview

let coverTimer: number | undefined;

function render() {
  el.files.innerHTML = "";
  for (const d of docs) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = msg().fileChip(d.name, d.pages.length);
    const x = document.createElement("button");
    x.title = msg().remove;
    x.textContent = "×";
    x.onclick = () => {
      docs = docs.filter((o) => o.id !== d.id);
      render();
    };
    chip.appendChild(x);
    el.files.appendChild(chip);
  }

  el.pages.innerHTML = "";
  const mode = el.mode.value as RasterMode;
  const items: { src: string; label: string; cover?: boolean; big: () => string }[] = [];
  if (hasCover()) {
    const c = coverCanvas();
    const cp: SourcePage = { canvas: c, thumb: "", faxThumb: {}, bilevel: {} };
    const src = view === "fax" ? faxThumbOf(cp, "text") : thumbOf(c);
    items.push({ src, label: msg().coverPage, cover: true, big: () => thumbOf(view === "fax" ? bilevelCanvas(bilevelOf(cp, "text")) : c, 1000) });
  }
  let n = 0;
  for (const d of docs) {
    for (const p of d.pages) {
      n++;
      const src = view === "fax" ? faxThumbOf(p, mode) : p.thumb;
      items.push({ src, label: msg().page(n), big: () => thumbOf(view === "fax" ? bilevelCanvas(bilevelOf(p, mode)) : p.canvas, 1000) });
    }
  }
  if (!docs.length && !items.length) {
    const empty = document.createElement("div");
    empty.className = "empty muted";
    empty.textContent = msg().noDocument;
    el.pages.appendChild(empty);
  }
  for (const it of items) {
    const fig = document.createElement("div");
    fig.className = `page${it.cover ? " cover" : ""}`;
    const img = document.createElement("img");
    img.src = it.src;
    img.alt = it.label;
    const cap = document.createElement("span");
    cap.textContent = it.label;
    fig.append(img, cap);
    fig.onclick = () => {
      el.lightboxImg.src = it.big();
      el.lightbox.classList.remove("hidden");
    };
    el.pages.appendChild(fig);
  }
  updateSendState();
}

function scheduleCover() {
  clearTimeout(coverTimer);
  coverTimer = window.setTimeout(render, 400);
}

function updateSendState() {
  const pages = totalPages();
  const hasNumber = el.number.value.replace(/[^\d]/g, "").length >= 3;
  const ready = connected && hasNumber && Boolean(el.sendWith.value) && pages > 0;
  el.send.disabled = !ready;
  if (!connected) setSummary(msg().summaryConnect);
  else if (!hasNumber) setSummary(msg().summaryNumber);
  else setSummary(msg().summaryReady(pages) + (pages > 10 ? ` · ${msg().summaryTooMany}` : ""));
}

// ---------------------------------------------------------------- connection

function applyInfo(i: FaxInfo) {
  info = i;
  el.sendWith.innerHTML = "";
  if (!i.senders.length) el.sendWith.add(textOption("noFaxNumber", ""));
  for (const s of i.senders) el.sendWith.add(new Option(s.label, s.value));
  el.phonebook.replaceChildren(textOption("manualEntry", "manu"));
  for (const b of i.phonebooks) el.phonebook.add(new Option(b.name, b.id));
  if (!el.sender.value.trim() && i.senderLong) el.sender.value = i.senderLong;
  updatePhonebook();
  // sender and sending number were filled in without an input event: redraw the cover page
  scheduleCover();
}

function updatePhonebook() {
  el.toList.innerHTML = "";
  const book = info?.phonebooks.find((b) => b.id === el.phonebook.value);
  for (const e of book?.entries ?? []) {
    const o = document.createElement("option");
    o.value = e.name;
    o.label = e.number;
    el.toList.appendChild(o);
  }
}

function setConnected(ok: boolean, text: () => string) {
  connected = ok;
  connText = text;
  el.connDot.classList.toggle("ok", ok);
  el.connText.textContent = text();
  updateSendState();
}

async function connect(override?: { url: string; username: string; password?: string }): Promise<Result> {
  setConnected(false, () => msg().connecting);
  const r = await window.fax.connect(override);
  if (r.ok && r.info) {
    applyInfo(r.info);
    const s = await window.fax.getSettings();
    setConnected(true, () => msg().connectedTo(s.url.replace(/^https?:\/\//, ""), r.username ?? ""));
    if (!r.info.configured) alertMsg(msg().faxNotConfigured);
  } else setConnected(false, () => (r.code === "cert-unknown" ? msg().certTitle : msg().notConnected));
  return r;
}

async function openSettings(message?: string) {
  const s = await window.fax.getSettings();
  el.setUrl.value = s.url ?? "http://fritz.box";
  el.setUser.value = s.username ?? "";
  el.setPass.value = "";
  el.setPass.dataset.i18nPlaceholder = s.hasPassword ? "passwordSaved" : "passwordHint";
  el.setLang.value = getLocale();
  translateDom();
  el.setMsg.textContent = message ?? "";
  el.setMsg.className = `msg${message ? " err" : ""}`;
  el.certBox.classList.add("hidden");
  pendingFingerprint = null;
  el.settings.showModal();
}

el.btnConnect.addEventListener("click", async (ev) => {
  ev.preventDefault();
  const url = el.setUrl.value.trim() || "http://fritz.box";
  const username = el.setUser.value.trim();
  const password = el.setPass.value;
  const patch: Record<string, unknown> = { url, username };
  if (password) patch.password = password;
  if (pendingFingerprint) {
    if (!el.certOk.checked) {
      el.setMsg.textContent = msg().certConfirmFirst;
      el.setMsg.className = "msg err";
      return;
    }
    patch.trustFingerprint = pendingFingerprint;
  }
  await window.fax.saveSettings(patch);
  el.setMsg.textContent = msg().connecting;
  el.setMsg.className = "msg";
  const r = await connect();
  if (r.ok) {
    el.settings.close();
    return;
  }
  if (r.code === "cert-unknown" && r.fingerprint) {
    pendingFingerprint = r.fingerprint;
    el.certFp.textContent = r.fingerprint;
    el.certOk.checked = false;
    el.certBox.classList.remove("hidden");
    el.setMsg.textContent = msg().certExplain;
    el.setMsg.className = "msg";
    return;
  }
  el.setMsg.textContent = r.message ?? msg().connectFailed;
  el.setMsg.className = "msg err";
});

// ---------------------------------------------------------------- sending

function step(text: string) {
  const items = el.progSteps.querySelectorAll("li");
  items.forEach((li) => li.classList.add("done"));
  const li = document.createElement("li");
  li.textContent = text;
  el.progSteps.appendChild(li);
}

function finish(ok: boolean, text: string) {
  el.progBar.className = ok ? "ok" : "err";
  el.progBar.style.width = "100%";
  el.progMsg.textContent = text;
  el.progMsg.className = `msg ${ok ? "ok" : "err"}`;
  el.progTitle.textContent = ok ? msg().sent : msg().notSent;
  el.progCancel.classList.add("hidden");
  el.progClose.classList.remove("hidden");
  el.tfa.classList.add("hidden");
}

window.fax.onEvent((ev) => {
  if (ev.type === "step") step(ev.text);
  else if (ev.type === "twofactor") {
    const c = ev.challenge;
    const ways: string[] = [];
    if (c.methods.includes("button")) ways.push(msg().tfaButton);
    if (c.methods.includes("dtmf") && c.code) ways.push(msg().tfaDial(c.code));
    el.tfaText.textContent = ways.length ? msg().tfaPlease(ways) : msg().tfaEnterCode;
    el.tfaTotp.classList.toggle("hidden", !c.totpAvailable);
    el.tfa.classList.remove("hidden");
    step(msg().tfaWaiting);
  } else if (ev.type === "status") {
    el.tfa.classList.add("hidden");
    el.progBar.className = ev.status.status === 4 ? "indeterminate" : "";
    el.progMsg.textContent = `FRITZ!Box: ${ev.status.statusText}`;
    el.progMsg.className = "msg";
  }
});

el.tfaSubmit.addEventListener("click", async () => {
  const ok = await window.fax.submitTotp(el.tfaCode.value.trim());
  if (!ok) el.tfaText.textContent = msg().tfaWrongCode;
});

el.send.addEventListener("click", async () => {
  if (el.send.disabled) return;
  const mode = el.mode.value as RasterMode;
  const pages: BilevelPage[] = [];
  if (hasCover()) {
    const cp: SourcePage = { canvas: coverCanvas(), thumb: "", faxThumb: {}, bilevel: {} };
    pages.push(bilevelOf(cp, "text"));
  }
  for (const d of docs) for (const p of d.pages) pages.push(bilevelOf(p, mode));

  el.progSteps.innerHTML = "";
  el.progBar.className = "";
  el.progBar.style.width = "0";
  el.progMsg.textContent = "";
  el.progTitle.textContent = msg().sending;
  el.progCancel.classList.remove("hidden");
  el.progClose.classList.add("hidden");
  el.tfa.classList.add("hidden");
  el.progress.showModal();

  const r = await window.fax.send({
    dest: el.number.value,
    src: el.sendWith.value,
    senderName: el.sender.value.trim().split(/\r?\n/)[0] ?? "",
    pages,
  });
  if (r.ok) {
    finish(true, msg().delivered(pages.length, el.number.value.trim()));
    window.fax.saveSettings({ senderName: el.sender.value, senderNumber: el.sendWith.value });
  } else finish(false, r.message ?? msg().unknownError);
});

el.progCancel.addEventListener("click", () => window.fax.cancel());
el.progClose.addEventListener("click", () => el.progress.close());
el.progress.addEventListener("cancel", (e) => {
  if (!el.progClose.classList.contains("hidden")) return;
  e.preventDefault();
});

// ---------------------------------------------------------------- wiring

el.drop.addEventListener("dragover", (e) => {
  e.preventDefault();
  el.drop.classList.add("over");
});
el.drop.addEventListener("dragleave", () => el.drop.classList.remove("over"));
el.drop.addEventListener("drop", (e) => {
  e.preventDefault();
  el.drop.classList.remove("over");
  const files = [...(e.dataTransfer?.files ?? [])].map((f) => ({ name: f.name, type: f.type, blob: f as Blob }));
  addFiles(files);
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());
const pick = async (e?: Event) => {
  e?.preventDefault();
  const f = await window.fax.openPdf();
  if (f) addFiles([{ name: f.name, type: "application/pdf", blob: new Blob([f.data as BlobPart], { type: "application/pdf" }) }]);
};
el.pick.addEventListener("click", pick);
el.drop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") pick(e);
});

el.viewOrig.onclick = () => {
  view = "orig";
  el.viewOrig.classList.add("on");
  el.viewFax.classList.remove("on");
  render();
};
el.viewFax.onclick = () => {
  view = "fax";
  el.viewFax.classList.add("on");
  el.viewOrig.classList.remove("on");
  render();
};
el.mode.onchange = () => {
  window.fax.saveSettings({ rasterMode: el.mode.value });
  render();
};
el.cover.onchange = () => {
  window.fax.saveSettings({ coverPage: el.cover.checked });
  render();
};
for (const input of [el.to, el.number, el.subject, el.text, el.sender]) input.addEventListener("input", scheduleCover);
el.number.addEventListener("input", updateSendState);
el.sendWith.addEventListener("change", scheduleCover);
el.phonebook.addEventListener("change", updatePhonebook);
el.to.addEventListener("input", () => {
  const book = info?.phonebooks.find((b) => b.id === el.phonebook.value);
  const hit = book?.entries.find((e) => e.name === el.to.value);
  if (hit) el.number.value = hit.number;
});
el.lightbox.onclick = () => el.lightbox.classList.add("hidden");
$("btnSettings").onclick = () => openSettings();

for (const [value, name] of Object.entries(LANGUAGE_NAMES)) el.setLang.add(new Option(name, value));
el.setLang.addEventListener("change", async () => {
  const language = el.setLang.value as Locale;
  setLocale(language);
  translateDom();
  el.connText.textContent = connText();
  el.setMsg.textContent = ""; // may hold an error in the previous language
  el.date.value = fmtDate();
  render();
  await window.fax.saveSettings({ language });
});

// the main process passes the language in the address, so the first paint is already right
setLocale(toLocale(new URLSearchParams(location.search).get("lang")));
translateDom();
el.connText.textContent = connText();
el.date.value = fmtDate();
setInterval(() => (el.date.value = fmtDate()), 30000);

(async () => {
  const s = await window.fax.getSettings();
  if (s.senderName) el.sender.value = s.senderName;
  if (s.rasterMode) el.mode.value = s.rasterMode;
  if (typeof s.coverPage === "boolean") el.cover.checked = s.coverPage;
  render();
  if (s.hasPassword || s.username) {
    const r = await connect();
    if (r.ok && s.senderNumber && [...el.sendWith.options].some((o) => o.value === s.senderNumber)) {
      el.sendWith.value = s.senderNumber;
      scheduleCover();
    }
    if (!r.ok) openSettings(r.code === "cert-unknown" ? undefined : r.message);
  } else openSettings();
})();

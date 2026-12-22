import { app, BrowserWindow, dialog, ipcMain, net, protocol, screen, shell } from "electron";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { BoxClient, BoxError, sendFax, SendEvent } from "../core/fritzbox";
import { getLocale, msg, setLocale, toLocale } from "../core/i18n";
import { BilevelPage, encodePages } from "../core/sff";
import { decryptPassword, encryptPassword, loadSettings, saveSettings, Settings } from "./settings";

if (process.env.PDF2FAX_USER_DATA) app.setPath("userData", process.env.PDF2FAX_USER_DATA);

let win: BrowserWindow | null = null;

// The renderer is served from app:// so that ES modules and the pdf.js worker load like on the web.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
const RENDERER_DIR = path.join(__dirname, "renderer");
let current: AbortController | null = null;
let box: BoxClient | null = null;

function makeBox(s: Settings, password?: string): BoxClient {
  return new BoxClient({
    url: s.url,
    username: s.username,
    password: password ?? decryptPassword(s),
    certFingerprint: s.certFingerprint,
  });
}

function errorPayload(e: unknown) {
  if (e instanceof BoxError) return { ok: false as const, code: e.code, message: e.message };
  return { ok: false as const, code: "error", message: e instanceof Error ? e.message : String(e) };
}

function createWindow() {
  // never larger than the screen: with Windows scaling above 100 % a fixed 860 px can reach
  // past the taskbar and cut off the bottom of the form
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, area.width),
    height: Math.min(860, area.height),
    minWidth: Math.min(980, area.width),
    minHeight: Math.min(560, area.height),
    title: msg().appTitle,
    backgroundColor: "#f4f6f9",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadURL(`app://local/index.html?lang=${getLocale()}`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

ipcMain.handle("settings:get", () => {
  const s = loadSettings();
  return { ...s, passwordEnc: undefined, hasPassword: Boolean(s.passwordEnc) };
});

ipcMain.handle(
  "settings:save",
  (_e, patch: Partial<Settings> & { password?: string; trustFingerprint?: string | null }) => {
    const s = loadSettings();
    const { password, trustFingerprint, ...rest } = patch;
    const next: Settings = { ...s, ...rest };
    if (rest.url !== undefined && rest.url !== s.url) next.certFingerprint = undefined;
    if (trustFingerprint !== undefined) next.certFingerprint = trustFingerprint ?? undefined;
    if (password !== undefined) Object.assign(next, encryptPassword(password));
    saveSettings(next);
    if (rest.language) setLocale(toLocale(rest.language));
    box = null;
    return true;
  },
);

/** Log in and read the fax setup of the box (sender numbers, phone books, sender name). */
ipcMain.handle("box:connect", async (_e, override?: { url: string; username: string; password?: string }) => {
  const s = loadSettings();
  const cfg = override ? { ...s, url: override.url, username: override.username } : s;
  if (override && override.url !== s.url) cfg.certFingerprint = undefined;
  const client = makeBox(cfg, override?.password ?? undefined);
  try {
    if (cfg.url.startsWith("https") && !cfg.certFingerprint) {
      // trust on first use: report the certificate, the user confirms it in the settings
      await client.raw("GET", "/login_sid.lua", { params: { version: "2" } });
      if (client.seenFingerprint) {
        return { ok: false, code: "cert-unknown", message: msg().certTitle, fingerprint: client.seenFingerprint };
      }
    }
    const info = await client.faxInfo();
    box = client;
    return { ok: true, info, username: client.username };
  } catch (e) {
    return errorPayload(e);
  }
});

ipcMain.handle("pdf:open", async () => {
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, {
    title: msg().choosePdf,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
    properties: ["openFile"],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  return { name: path.basename(p), data: new Uint8Array(fs.readFileSync(p)) };
});

ipcMain.handle(
  "fax:send",
  async (e, job: { dest: string; src: string; senderName: string; pages: BilevelPage[] }) => {
    if (current) return { ok: false, code: "busy", message: msg().errBusy };
    const send = (ev: SendEvent) => e.sender.send("fax:event", ev);
    current = new AbortController();
    try {
      const sff = encodePages(job.pages.map((p) => ({ height: p.height, data: new Uint8Array(p.data) })));
      if (!box) box = makeBox(loadSettings());
      const status = await sendFax(
        box,
        { dest: job.dest, src: job.src, senderName: job.senderName, sff, pages: job.pages.length },
        send,
        { signal: current.signal },
      );
      return { ok: true, status };
    } catch (err) {
      return errorPayload(err);
    } finally {
      current = null;
    }
  },
);

ipcMain.handle("fax:cancel", () => {
  current?.abort();
  return true;
});

ipcMain.handle("fax:totp", async (_e, code: string) => {
  if (!box) return false;
  try {
    return await box.tfaTotp(code);
  } catch {
    return false;
  }
});

app.whenReady().then(() => {
  setLocale(toLocale(loadSettings().language ?? app.getLocale()));
  protocol.handle("app", (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(RENDERER_DIR, rel));
    if (!file.startsWith(RENDERER_DIR + path.sep)) return new Response("not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  box?.logout();
  if (process.platform !== "darwin") app.quit();
});

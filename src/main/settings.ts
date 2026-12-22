import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { Locale } from "../core/i18n";

export interface Settings {
  url: string;
  username: string;
  /** Encrypted with the OS keychain when available (safeStorage), else base64. */
  passwordEnc?: string;
  passwordPlain?: boolean;
  certFingerprint?: string;
  senderName?: string;
  senderNumber?: string;
  rasterMode?: "text" | "photo";
  coverPage?: boolean;
  /** Unset = follow the operating system. */
  language?: Locale;
}

const DEFAULTS: Settings = { url: "http://fritz.box", username: "", coverPage: true, rasterMode: "text" };

function file(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(s, null, 2), { mode: 0o600 });
}

export function encryptPassword(pw: string): Pick<Settings, "passwordEnc" | "passwordPlain"> {
  if (safeStorage.isEncryptionAvailable()) {
    return { passwordEnc: safeStorage.encryptString(pw).toString("base64"), passwordPlain: false };
  }
  return { passwordEnc: Buffer.from(pw, "utf8").toString("base64"), passwordPlain: true };
}

export function decryptPassword(s: Settings): string {
  if (!s.passwordEnc) return "";
  const buf = Buffer.from(s.passwordEnc, "base64");
  if (s.passwordPlain) return buf.toString("utf8");
  try {
    return safeStorage.decryptString(buf);
  } catch {
    return "";
  }
}

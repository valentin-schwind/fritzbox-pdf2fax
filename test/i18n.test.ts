import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import { BoxClient, sendFax } from "../src/core/fritzbox";
import { LANGUAGE_NAMES, Locale, msg, setLocale, toLocale } from "../src/core/i18n";

afterEach(() => setLocale("en"));

describe("i18n", () => {
  it("picks the language from the system locale, English as fallback", () => {
    expect(["de", "de-AT", "de_CH", "en-US", "fr-FR", "constructor", "", undefined].map(toLocale)).toEqual([
      "de", "de", "de", "en", "en", "en", "en", "en",
    ]);
  });

  it("handles singular and plural", () => {
    expect([msg().summaryReady(1), msg().summaryReady(3)]).toEqual(["1 page ready", "3 pages ready"]);
    setLocale("de");
    expect([msg().summaryReady(1), msg().summaryReady(3)]).toEqual(["1 Seite bereit", "3 Seiten bereit"]);
  });

  it("knows every text the HTML refers to, in every language", () => {
    const html = fs.readFileSync("src/renderer/index.html", "utf8");
    const keys = [...html.matchAll(/data-i18n(?:-\w+)?="(\w+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(30);
    for (const l of Object.keys(LANGUAGE_NAMES) as Locale[]) {
      setLocale(l);
      const texts = msg() as unknown as Record<string, unknown>;
      expect(keys.filter((k) => typeof texts[k] !== "string" || !texts[k])).toEqual([]);
    }
  });

  it("reports box errors in the chosen language", async () => {
    const job = { dest: "", src: "1", senderName: "", sff: new Uint8Array(), pages: 1 };
    const send = () => sendFax(new BoxClient({ url: "http://127.0.0.1", password: "" }), job, () => {});
    await expect(send()).rejects.toThrow("Please enter a fax number.");
    setLocale("de");
    await expect(send()).rejects.toThrow("Bitte eine Faxnummer angeben.");
  });
});

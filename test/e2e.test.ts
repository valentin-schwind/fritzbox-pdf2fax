/**
 * Drives the real Electron app against the mock FRITZ!Box: connect, drop a PDF,
 * fill the form, check the preview and send. Screenshots go to test-results/.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, expect, it } from "vitest";
import { decodePages, LINE_WIDTH } from "../src/core/sff";
import { MockBox, startMockBox } from "./mockbox";

const require = createRequire(import.meta.url);
const { _electron } = require("playwright");

let box: MockBox;
let app: any;
let page: any;
const shots = path.resolve("test-results");

beforeAll(async () => {
  box = await startMockBox({ needs2FA: false, pollsPerPhase: 2 });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "pdf2fax-"));
  fs.writeFileSync(
    path.join(userData, "settings.json"),
    JSON.stringify({ url: box.url, username: "", passwordEnc: Buffer.from("geheim").toString("base64"), passwordPlain: true }),
  );
  fs.mkdirSync(shots, { recursive: true });
  app = await _electron.launch({
    // PDF2FAX_APP points at a packaged app, so the same test can check the finished downloads
    executablePath: process.env.PDF2FAX_APP ?? (require("electron") as string),
    args: process.env.PDF2FAX_APP ? [] : [".", "--no-sandbox"],
    // users start the finished app with the sandbox on (Chromium refuses that only for root)
    chromiumSandbox: Boolean(process.env.PDF2FAX_APP) && process.getuid?.() !== 0,
    env: { ...process.env, PDF2FAX_USER_DATA: userData },
  });
  page = await app.firstWindow();
  page.on("console", (m: any) => m.type() === "error" && console.log("renderer:", m.text()));
  await page.setViewportSize({ width: 1280, height: 860 });
}, 60000);

afterAll(async () => {
  await app?.close();
  await box?.close();
});

it("connects, previews and sends a PDF", async () => {
  await page.waitForSelector("#connDot.ok", { timeout: 20000 });
  expect(await page.textContent("#connText")).toContain("fritz1234");
  expect(await page.$$eval("#sendWith option", (o: HTMLOptionElement[]) => o.map((x) => x.value))).toEqual(["87654321", "87654322"]);

  const pdf = fs.readFileSync("test/fixtures/sample.pdf").toString("base64");
  await page.evaluate((b64: string) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "Rechnung.pdf", { type: "application/pdf" }));
    document.getElementById("dropzone")!.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true }));
  }, pdf);
  await page.waitForSelector(".page:nth-child(2) img", { timeout: 20000 });

  await page.selectOption("#phonebook", "0");
  await page.fill("#to", "Praxis Dr. Muster");
  await page.dispatchEvent("#to", "input");
  expect(await page.inputValue("#faxnumber")).toBe("030 1234567");
  await page.fill("#subject", "Unterlagen zur Rechnung 2026-001");
  await page.fill("#text", "Sehr geehrte Damen und Herren,\n\nanbei die angeforderten Unterlagen.\n\nMit freundlichen Grüßen\nVali");
  await page.waitForTimeout(700);
  expect(await page.$$eval(".page span", (s: HTMLElement[]) => s.map((x) => x.textContent))).toEqual(["Deckblatt", "Seite 1", "Seite 2"]);
  await page.screenshot({ path: path.join(shots, "app-original.png") });

  await page.click("#viewFax");
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shots, "app-faxansicht.png") });

  await page.click("#btnSend");
  await page.waitForSelector("#progClose:not(.hidden)", { timeout: 30000 });
  await page.screenshot({ path: path.join(shots, "app-gesendet.png") });
  expect(await page.textContent("#progTitle")).toBe("Fax gesendet");
  expect(box.uploads).toHaveLength(1);
  expect(box.uploads[0]).toMatchObject({ dest: "0301234567", src: "87654321", pages: 3 });
  // what the box received, as PBM (P4 uses the same bit layout: MSB first, 1 = black)
  decodePages(new Uint8Array(box.uploads[0].sff)).forEach((p, i) => {
    const head = Buffer.from(`P4\n${LINE_WIDTH} ${p.height}\n`);
    fs.writeFileSync(path.join(shots, `fax-seite-${i + 1}.pbm`), Buffer.concat([head, Buffer.from(p.data)]));
  });
}, 90000);

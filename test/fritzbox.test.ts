import { afterEach, describe, expect, it } from "vitest";
import { BoxClient, BoxError, challengeResponse, cleanNumber, parseFaxPage, parseUploadAnswer, sendFax, SendEvent } from "../src/core/fritzbox";
import { encodePages, ROW_BYTES } from "../src/core/sff";
import { faxPageHtml, MockBox, startMockBox } from "./mockbox";

const page = () => ({ height: 10, data: new Uint8Array(10 * ROW_BYTES).fill(0x0f) });
let box: MockBox | undefined;
afterEach(async () => {
  await box?.close();
  box = undefined;
});

describe("helpers", () => {
  it("answers the legacy MD5 challenge like AVM documents it", () => {
    // example from AVM's "Session-ID" technical note
    expect(challengeResponse("1234567z", "äbc")).toBe("1234567z-9e224a41eeefa284df7bb0f26c2913e2");
  });

  it("cleans phone numbers", () => {
    expect(cleanNumber(" 030 / 123-45 67 ")).toBe("0301234567");
    expect(cleanNumber("+49 (30) 1234567")).toBe("+49301234567");
  });

  it("parses the fax page", () => {
    const info = parseFaxPage(faxPageHtml());
    expect(info.configured).toBe(true);
    expect(info.senders.map((s) => s.value)).toEqual(["87654321", "87654322"]);
    expect(info.senderLong).toBe("Vali Beispiel\nMusterstraße 1\n10115 Berlin");
    expect(info.identifier).toBe("+49 30 87654321");
    expect(info.phonebooks[0].name).toBe("Telefonbuch");
    expect(info.phonebooks[0].entries[0]).toEqual({ name: "Praxis Dr. Muster", number: "030 1234567" });
  });

  it("refuses an unexpected page", () => {
    expect(() => parseFaxPage("<html>login</html>")).toThrow(BoxError);
  });

  it("reads the upload answer", () => {
    expect(parseUploadAnswer('<input name="progress">')).toBeNull();
    expect(parseUploadAnswer("<p>Fehler (Die Ausführung muss zusätzlich bestätigt werden.)</p>")).toContain("bestätigt");
  });
});

describe("against a mock FRITZ!Box", () => {
  it("logs in with PBKDF2 and reads the fax setup", async () => {
    box = await startMockBox();
    const client = new BoxClient({ url: box.url, password: "geheim" });
    const info = await client.faxInfo();
    expect(client.username).toBe("fritz1234");
    expect(info.senders).toHaveLength(2);
  });

  it("reports a wrong password", async () => {
    box = await startMockBox();
    const client = new BoxClient({ url: box.url, password: "falsch" });
    await expect(client.faxInfo()).rejects.toMatchObject({ code: "login" });
  });

  it("sends a fax end to end", async () => {
    box = await startMockBox();
    const client = new BoxClient({ url: box.url, password: "geheim" });
    const events: SendEvent[] = [];
    const st = await sendFax(
      client,
      { dest: "030 123 4567", src: "87654321", senderName: "Vali", sff: encodePages([page(), page()]), pages: 2 },
      (e) => events.push(e),
      { pollMs: 5 },
    );
    expect(st.status).toBe(1);
    expect(box.prechecks).toEqual([{ dest: "0301234567", from: "Vali" }]);
    expect(box.uploads).toHaveLength(1);
    expect(box.uploads[0]).toMatchObject({ dest: "0301234567", src: "87654321", pages: 2 });
    expect(events.some((e) => e.type === "status" && e.status.status === 4)).toBe(true);
    expect(events.at(-1)?.type).toBe("done");
  });

  it("waits for the second factor when the box asks for it", async () => {
    box = await startMockBox({ needs2FA: true });
    const client = new BoxClient({ url: box.url, password: "geheim" });
    const events: SendEvent[] = [];
    await sendFax(
      client,
      { dest: "+4930123456", src: "87654321", senderName: "", sff: encodePages([page()]), pages: 1 },
      (e) => events.push(e),
      { pollMs: 5 },
    );
    const tfa = events.find((e) => e.type === "twofactor");
    expect(tfa && tfa.type === "twofactor" && tfa.challenge).toEqual({ methods: ["button", "dtmf"], code: "4711", totpAvailable: false });
    expect(box.uploads).toHaveLength(1);
  });

  it("reports a failed transmission with the box's reason", async () => {
    box = await startMockBox({ reason: 0x3301 });
    const client = new BoxClient({ url: box.url, password: "geheim" });
    await expect(
      sendFax(client, { dest: "0301234567", src: "87654321", senderName: "", sff: encodePages([page()]), pages: 1 }, () => {}, { pollMs: 5 }),
    ).rejects.toThrow(/0x3301/);
  });

  it("passes the box's validation error on", async () => {
    box = await startMockBox();
    const client = new BoxClient({ url: box.url, password: "geheim" });
    await expect(
      sendFax(client, { dest: "12", src: "87654321", senderName: "", sff: encodePages([page()]), pages: 1 }, () => {}, { pollMs: 5 }),
    ).rejects.toThrow("Ungültige Faxnummer");
    expect(box.uploads).toHaveLength(0);
  });

  it("never uploads a broken document", async () => {
    box = await startMockBox();
    const client = new BoxClient({ url: box.url, password: "geheim" });
    await expect(client.upload(new TextEncoder().encode("%PDF"), "0301234567", "87654321")).rejects.toThrow();
    expect(box.uploads).toHaveLength(0);
  });

  it("logs in again when the session expired", async () => {
    box = await startMockBox();
    const client = new BoxClient({ url: box.url, password: "geheim" });
    await client.login();
    client.sid = "ffffffffffffffff";
    const info = await client.faxInfo();
    expect(info.configured).toBe(true);
  });
});

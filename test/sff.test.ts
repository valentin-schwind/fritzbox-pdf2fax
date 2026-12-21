import { describe, expect, it } from "vitest";
import { linesForPage, toBilevel } from "../src/core/raster";
import { A4_LINES, decodePages, decodeRow, encodePages, encodeRow, LINE_WIDTH, pageRows, ROW_BYTES, SffError, validate } from "../src/core/sff";

function randomPage(height: number, seed = 1): Uint8Array {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const data = new Uint8Array(height * ROW_BYTES);
  for (let y = 0; y < height; y++) {
    // mix of long runs and noise, like text on paper
    let x = 0;
    let black = rnd() < 0.5;
    while (x < LINE_WIDTH) {
      const run = Math.min(LINE_WIDTH - x, Math.floor(rnd() ** 3 * 900) + 1);
      if (black) for (let i = x; i < x + run; i++) data[y * ROW_BYTES + (i >> 3)] |= 0x80 >> (i & 7);
      x += run;
      black = !black;
    }
  }
  return data;
}

describe("Modified Huffman rows", () => {
  it("encodes an all-white row as white 1728 (makeup 1728 + term 0)", () => {
    const row = encodeRow(new Uint8Array(ROW_BYTES));
    // 010011011 + 00110101, LSB first
    expect([...row]).toEqual([0xb2, 0x59, 0x01]);
    expect(decodeRow(row)).toEqual(new Uint8Array(ROW_BYTES));
  });

  it("starts with a white run of length 0 when the row begins black", () => {
    const data = new Uint8Array(ROW_BYTES);
    data[0] = 0x80;
    expect(decodeRow(encodeRow(data))).toEqual(data);
  });

  it("round-trips random rows, including runs over 64 and full black", () => {
    const page = randomPage(300, 7);
    for (let y = 0; y < 300; y++) {
      const row = page.subarray(y * ROW_BYTES, (y + 1) * ROW_BYTES);
      expect(decodeRow(encodeRow(row))).toEqual(row);
    }
    const black = new Uint8Array(ROW_BYTES).fill(0xff);
    expect(decodeRow(encodeRow(black))).toEqual(black);
  });
});

describe("SFF documents", () => {
  it("writes the header layout the box expects", () => {
    const sff = encodePages([{ height: 2, data: new Uint8Array(2 * ROW_BYTES) }]);
    expect(String.fromCharCode(...sff.subarray(0, 4))).toBe("Sfff");
    expect(sff[4]).toBe(1);
    expect(sff[10] | (sff[11] << 8)).toBe(28);
    expect([...sff.subarray(28, 32)]).toEqual([0xfe, 0x10, 1, 0]);
    expect(sff[34] | (sff[35] << 8)).toBe(1728);
    expect([...sff.subarray(sff.length - 2)]).toEqual([0xfe, 0x00]);
  });

  it("round-trips several full A4 pages", () => {
    const pages = [1, 2, 3].map((seed) => ({ height: A4_LINES, data: randomPage(A4_LINES, seed) }));
    const sff = encodePages(pages);
    expect(validate(sff)).toBe(3);
    const back = decodePages(sff);
    expect(back.map((p) => p.height)).toEqual([A4_LINES, A4_LINES, A4_LINES]);
    back.forEach((p, i) => expect(p.data).toEqual(pages[i].data));
  });

  it("uses the 3-byte length prefix for rows longer than 216 bytes", () => {
    // alternating single pixels give the longest rows
    const data = new Uint8Array(ROW_BYTES).fill(0xaa);
    const sff = encodePages([{ height: 1, data }]);
    expect(sff[46]).toBe(0);
    expect(pageRows(sff)[0][0]!.length).toBeGreaterThan(216);
    expect(decodePages(sff)[0].data).toEqual(data);
  });

  it("rejects broken input", () => {
    expect(() => encodePages([])).toThrow(SffError);
    expect(() => encodePages([{ height: 2, data: new Uint8Array(10) }])).toThrow(SffError);
    expect(() => validate(new TextEncoder().encode("%PDF-1.7 not a fax"))).toThrow(SffError);
    const sff = encodePages([{ height: 3, data: randomPage(3) }]);
    expect(() => validate(sff.subarray(0, sff.length - 5))).toThrow(SffError);
  });
});

describe("raster", () => {
  it("maps A4 to 2287 fine lines", () => {
    expect(linesForPage(595.28, 841.89)).toBe(A4_LINES);
  });

  it("thresholds and dithers an RGBA bitmap", () => {
    const h = 4;
    const rgba = new Uint8Array(LINE_WIDTH * h * 4);
    for (let i = 0; i < LINE_WIDTH * h; i++) {
      const v = i % LINE_WIDTH < 864 ? 0 : 255; // left half black
      rgba.set([v, v, v, 255], i * 4);
    }
    const page = toBilevel(rgba, h, "text");
    expect(page.data[0]).toBe(0xff);
    expect(page.data[ROW_BYTES - 1]).toBe(0);
    const gray = new Uint8Array(LINE_WIDTH * h * 4).map((_, i) => (i % 4 === 3 ? 255 : 128));
    const dithered = toBilevel(gray, h, "photo");
    let black = 0;
    for (const b of dithered.data) for (let k = 0; k < 8; k++) black += (b >> k) & 1;
    expect(black / (LINE_WIDTH * h)).toBeGreaterThan(0.4);
    expect(black / (LINE_WIDTH * h)).toBeLessThan(0.6);
  });

  it("treats transparent pixels as white paper", () => {
    const rgba = new Uint8Array(LINE_WIDTH * 4); // all zero = transparent black
    expect(toBilevel(rgba, 1).data.every((b) => b === 0)).toBe(true);
  });
});

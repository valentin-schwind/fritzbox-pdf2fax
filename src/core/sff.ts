/**
 * Structured Fax File (SFF) writer and reader.
 *
 * The FRITZ!Box web interface ("Fax senden") renders the fax in the browser, encodes it as SFF
 * and uploads it base64-encoded. This module produces the same structure:
 *
 *  - file header "Sfff", version 1, first page header at offset 28
 *  - per page: page header FE 10, vertical resolution "fine" (7.7 lines/mm), 1728 pixels per line
 *  - per row: ITU-T T.4 Modified Huffman (1D), LSB first, byte aligned,
 *    length prefix 1..216 or 00 lo hi
 *  - end of document FE 00
 *
 * Pages are passed as packed bilevel bitmaps: 216 bytes per row, MSB first, bit set = black.
 * The code tables are the ones published in ITU-T T.4.
 */

export const LINE_WIDTH = 1728;
export const ROW_BYTES = LINE_WIDTH / 8;
/** Vertical resolution "fine". */
export const LINES_PER_MM = 7.7;
/** The box treats the 1728 pixels of a line as the width of an A4 page. */
export const PAGE_WIDTH_MM = 210;
export const A4_LINES = Math.round(297 * LINES_PER_MM); // 2287

export class SffError extends Error {}

export interface BilevelPage {
  /** Number of rows. */
  height: number;
  /** height * ROW_BYTES bytes, MSB first, 1 = black. */
  data: Uint8Array;
}

const WHITE_TERM = (
  "00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 " +
  "110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 " +
  "0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 " +
  "00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 " +
  "00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 " +
  "00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 " +
  "00110011 00110100"
).split(" ");
// make-up codes for 64, 128, ..., 1728
const WHITE_MAKEUP = (
  "11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 " +
  "011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 " +
  "011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011"
).split(" ");
const BLACK_TERM = (
  "0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 " +
  "00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 " +
  "00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 " +
  "000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 " +
  "000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 " +
  "000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 " +
  "000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 " +
  "000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 " +
  "000001011001 000000101011 000000101100 000001011010 000001100110 000001100111"
).split(" ");
const BLACK_MAKEUP = (
  "0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 " +
  "000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 " +
  "0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 " +
  "0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 " +
  "0000001011011 0000001100100 0000001100101"
).split(" ");

if (
  WHITE_TERM.length !== 64 ||
  BLACK_TERM.length !== 64 ||
  WHITE_MAKEUP.length !== LINE_WIDTH / 64 ||
  BLACK_MAKEUP.length !== LINE_WIDTH / 64
) {
  throw new Error("Modified Huffman tables are broken");
}

interface Code {
  bits: number;
  len: number;
}

function toCode(s: string): Code {
  return { bits: parseInt(s, 2), len: s.length };
}

function runCodes(term: string[], makeup: string[]): Code[][] {
  const out: Code[][] = [];
  for (let n = 0; n <= LINE_WIDTH; n++) {
    const parts: Code[] = [];
    if (n >= 64) parts.push(toCode(makeup[Math.floor(n / 64) - 1]));
    parts.push(toCode(term[n % 64]));
    out.push(parts);
  }
  return out;
}

const WHITE_CODES = runCodes(WHITE_TERM, WHITE_MAKEUP);
const BLACK_CODES = runCodes(BLACK_TERM, BLACK_MAKEUP);

/** Writes codes LSB first: the first bit of a code ends up in bit 0 of the byte. */
class BitWriter {
  private buf: number[] = [];
  private cur = 0;
  private n = 0;

  write(code: Code): void {
    for (let i = code.len - 1; i >= 0; i--) {
      if ((code.bits >> i) & 1) this.cur |= 1 << this.n;
      if (++this.n === 8) {
        this.buf.push(this.cur);
        this.cur = 0;
        this.n = 0;
      }
    }
  }

  finish(): number[] {
    if (this.n > 0) this.buf.push(this.cur);
    return this.buf;
  }
}

function pixel(row: Uint8Array, offset: number, x: number): number {
  return (row[offset + (x >> 3)] >> (7 - (x & 7))) & 1;
}

/** MH-encode one packed row (216 bytes at `offset`). */
export function encodeRow(data: Uint8Array, offset = 0): Uint8Array {
  const w = new BitWriter();
  let color = 0; // 0 = white; every row starts with a white run (possibly of length 0)
  let x = 0;
  while (x < LINE_WIDTH) {
    let end = x;
    while (end < LINE_WIDTH && pixel(data, offset, end) === color) end++;
    for (const c of (color ? BLACK_CODES : WHITE_CODES)[end - x]) w.write(c);
    x = end;
    color ^= 1;
  }
  return Uint8Array.from(w.finish());
}

const FILE_HEADER = (() => {
  const b = new Uint8Array(28);
  const v = new DataView(b.buffer);
  b.set([0x53, 0x66, 0x66, 0x66], 0); // "Sfff"
  b[4] = 1; // version
  b[5] = 0; // reserved
  v.setUint16(6, 0, true); // user information
  v.setUint16(8, 0, true); // page count (0 = unknown, like the web interface)
  v.setUint16(10, 28, true); // offset of the first page header
  v.setUint32(12, 0, true); // offset of the last page header
  v.setUint32(16, 0, true); // offset of the document end
  b.set(new TextEncoder().encode("pdf2fax "), 20);
  return b;
})();

const PAGE_HEADER = (() => {
  const b = new Uint8Array(18);
  const v = new DataView(b.buffer);
  b[0] = 0xfe;
  b[1] = 16; // header length
  b[2] = 1; // vertical resolution: fine
  b[3] = 0; // horizontal resolution: 203 dpi
  b[4] = 0; // coding: Modified Huffman
  b[5] = 0; // reserved
  v.setUint16(6, LINE_WIDTH, true);
  v.setUint16(8, 0, true); // page length (unknown)
  v.setUint32(10, 1, true); // offset of the previous page
  v.setUint32(14, 0, true); // offset of the next page
  return b;
})();

class ByteSink {
  private chunks: Uint8Array[] = [];
  length = 0;

  push(b: Uint8Array | number[]): void {
    const u = b instanceof Uint8Array ? b : Uint8Array.from(b);
    this.chunks.push(u);
    this.length += u.length;
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let pos = 0;
    for (const c of this.chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }
}

/** Encode bilevel pages into one SFF document. */
export function encodePages(pages: BilevelPage[]): Uint8Array {
  if (pages.length === 0) throw new SffError("Ein Fax braucht mindestens eine Seite.");
  const out = new ByteSink();
  out.push(FILE_HEADER);
  const cache = new Map<string, Uint8Array>();
  pages.forEach((page, i) => {
    if (page.height <= 0) throw new SffError(`Seite ${i + 1} ist leer.`);
    if (page.data.length !== page.height * ROW_BYTES) {
      throw new SffError(`Seite ${i + 1}: erwartet ${page.height * ROW_BYTES} Bytes, erhalten ${page.data.length}.`);
    }
    out.push(PAGE_HEADER);
    for (let y = 0; y < page.height; y++) {
      const off = y * ROW_BYTES;
      const key = rowKey(page.data, off);
      let rec = cache.get(key);
      if (!rec) {
        const coded = encodeRow(page.data, off);
        const prefix = coded.length <= 216 ? [coded.length] : [0, coded.length & 0xff, coded.length >> 8];
        rec = new Uint8Array(prefix.length + coded.length);
        rec.set(prefix, 0);
        rec.set(coded, prefix.length);
        if (cache.size < 4096) cache.set(key, rec);
      }
      out.push(rec);
    }
  });
  out.push([0xfe, 0x00]);
  return out.bytes();
}

function rowKey(data: Uint8Array, off: number): string {
  // rows of a scanned page repeat often (white lines, rules); a cheap key keeps encoding fast
  let s = "";
  for (let i = 0; i < ROW_BYTES; i += 2) s += String.fromCharCode(data[off + i] | (data[off + i + 1] << 8));
  return s;
}

/** Coded rows of every page; `null` stands for a white line from a skip record. */
export function pageRows(data: Uint8Array): (Uint8Array | null)[][] {
  if (data.length < 20 || String.fromCharCode(...data.subarray(0, 4)) !== "Sfff") {
    throw new SffError("Kein SFF-Dokument.");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = view.getUint16(10, true);
  const pages: (Uint8Array | null)[][] = [];
  let current: (Uint8Array | null)[] | null = null;
  const need = (n: number) => {
    if (pos + n > data.length) throw new SffError("SFF-Dokument ist abgeschnitten.");
  };
  for (;;) {
    need(1);
    const rec = data[pos];
    if (rec === 254) {
      need(2);
      const size = data[pos + 1];
      if (size === 0) {
        if (current) pages.push(current);
        break;
      }
      if (current) pages.push(current);
      need(8);
      const lineLen = view.getUint16(pos + 6, true);
      if (lineLen !== LINE_WIDTH) throw new SffError(`Nicht unterstützte Zeilenlänge ${lineLen}.`);
      current = [];
      pos += 2 + size;
      continue;
    }
    if (!current) throw new SffError("Zeilendaten vor dem ersten Seitenkopf.");
    let n: number;
    if (rec === 0) {
      need(3);
      n = view.getUint16(pos + 1, true);
      pos += 3;
    } else if (rec <= 216) {
      n = rec;
      pos += 1;
    } else if (rec <= 253) {
      for (let i = 0; i < rec - 216; i++) current.push(null);
      pos += 1;
      continue;
    } else {
      need(2);
      pos += 2 + data[pos + 1];
      continue;
    }
    need(n);
    current.push(data.subarray(pos, pos + n));
    pos += n;
  }
  if (pages.length === 0) throw new SffError("SFF-Dokument hat keine Seiten.");
  return pages;
}

interface DecodeNode {
  [bit: number]: DecodeNode | undefined;
  run?: number;
  makeup?: boolean;
}

function buildTree(term: string[], makeup: string[]): DecodeNode {
  const root: DecodeNode = {};
  const add = (code: string, run: number, isMakeup: boolean) => {
    let node = root;
    for (const ch of code) {
      const b = ch === "1" ? 1 : 0;
      node = node[b] ??= {};
    }
    node.run = run;
    node.makeup = isMakeup;
  };
  term.forEach((c, n) => add(c, n, false));
  makeup.forEach((c, i) => add(c, 64 * (i + 1), true));
  return root;
}

const WHITE_TREE = buildTree(WHITE_TERM, WHITE_MAKEUP);
const BLACK_TREE = buildTree(BLACK_TERM, BLACK_MAKEUP);

/** Decode one MH row into a packed row (216 bytes, 1 = black). */
export function decodeRow(coded: Uint8Array): Uint8Array {
  const out = new Uint8Array(ROW_BYTES);
  let bitPos = 0;
  const totalBits = coded.length * 8;
  const nextBit = () => {
    if (bitPos >= totalBits) throw new SffError("Zeile endet mitten im Code.");
    const b = (coded[bitPos >> 3] >> (bitPos & 7)) & 1;
    bitPos++;
    return b;
  };
  let x = 0;
  let black = false;
  while (x < LINE_WIDTH) {
    let node: DecodeNode | undefined = black ? BLACK_TREE : WHITE_TREE;
    while (node && node.run === undefined) node = node[nextBit()];
    if (!node) throw new SffError("Ungültiger Modified-Huffman-Code.");
    const run = node.run!;
    if (x + run > LINE_WIDTH) throw new SffError("Zeile ist zu lang.");
    if (black) for (let i = x; i < x + run; i++) out[i >> 3] |= 0x80 >> (i & 7);
    x += run;
    if (!node.makeup) black = !black;
  }
  return out;
}

/** Decode an SFF document into bilevel pages. */
export function decodePages(data: Uint8Array): BilevelPage[] {
  return pageRows(data).map((rows) => {
    const page = new Uint8Array(rows.length * ROW_BYTES);
    rows.forEach((r, y) => {
      if (r) page.set(decodeRow(r), y * ROW_BYTES);
    });
    return { height: rows.length, data: page };
  });
}

/** Check that a document parses and every row decodes; throws SffError otherwise. */
export function validate(data: Uint8Array): number {
  const pages = pageRows(data);
  pages.forEach((rows, i) => {
    if (rows.length === 0) throw new SffError(`Seite ${i + 1} ist leer.`);
    for (const r of rows) if (r) decodeRow(r);
  });
  return pages.length;
}

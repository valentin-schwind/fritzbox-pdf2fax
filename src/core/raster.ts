import { BilevelPage, LINES_PER_MM, LINE_WIDTH, PAGE_WIDTH_MM, ROW_BYTES } from "./sff";

export type RasterMode = "text" | "photo";

/**
 * Number of fax lines for a page of the given aspect ratio.
 * The 1728 pixels of a line span the page width (treated as 210 mm, like the box does),
 * the vertical resolution is 7.7 lines per mm. A4 portrait gives 2287 lines.
 */
export function linesForPage(widthPt: number, heightPt: number): number {
  return Math.max(1, Math.round(PAGE_WIDTH_MM * (heightPt / widthPt) * LINES_PER_MM));
}

/** Luminance 0..255 from RGBA; transparent pixels count as white paper. */
function luminance(rgba: Uint8ClampedArray | Uint8Array, i: number): number {
  const a = rgba[i + 3] / 255;
  const l = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  return l * a + 255 * (1 - a);
}

/**
 * Turn an RGBA bitmap of exactly 1728 × height pixels into a packed bilevel page.
 * "text" uses a fixed threshold (sharp letters), "photo" uses Floyd–Steinberg dithering.
 */
export function toBilevel(
  rgba: Uint8ClampedArray | Uint8Array,
  height: number,
  mode: RasterMode = "text",
  threshold = 160,
): BilevelPage {
  if (rgba.length !== LINE_WIDTH * height * 4) {
    throw new Error(`Bitmap muss ${LINE_WIDTH} × ${height} Pixel groß sein.`);
  }
  const out = new Uint8Array(ROW_BYTES * height);
  if (mode === "text") {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < LINE_WIDTH; x++) {
        if (luminance(rgba, (y * LINE_WIDTH + x) * 4) < threshold) {
          out[y * ROW_BYTES + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    return { height, data: out };
  }
  let cur = new Float32Array(LINE_WIDTH + 2);
  let next = new Float32Array(LINE_WIDTH + 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < LINE_WIDTH; x++) cur[x + 1] += luminance(rgba, (y * LINE_WIDTH + x) * 4);
    for (let x = 0; x < LINE_WIDTH; x++) {
      const old = cur[x + 1];
      const black = old < 128;
      if (black) out[y * ROW_BYTES + (x >> 3)] |= 0x80 >> (x & 7);
      const err = old - (black ? 0 : 255);
      cur[x + 2] += (err * 7) / 16;
      next[x] += (err * 3) / 16;
      next[x + 1] += (err * 5) / 16;
      next[x + 2] += err / 16;
    }
    [cur, next] = [next, cur];
    next.fill(0);
  }
  return { height, data: out };
}

/** Expand a packed bilevel page back to RGBA (for the on-screen fax preview). */
export function bilevelToRgba(page: BilevelPage): Uint8ClampedArray {
  const out = new Uint8ClampedArray(LINE_WIDTH * page.height * 4);
  for (let y = 0; y < page.height; y++) {
    for (let x = 0; x < LINE_WIDTH; x++) {
      const black = (page.data[y * ROW_BYTES + (x >> 3)] >> (7 - (x & 7))) & 1;
      const v = black ? 0 : 255;
      const i = (y * LINE_WIDTH + x) * 4;
      out[i] = out[i + 1] = out[i + 2] = v;
      out[i + 3] = 255;
    }
  }
  return out;
}

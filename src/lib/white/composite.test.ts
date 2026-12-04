import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { compositeOn, compositeOnWhite, cropFor, maskChannel, whiteVersion } from "./composite";

/** A random-looking but repeatable RGB picture. */
function picture(w: number, h: number): Uint8Array {
  const px = new Uint8Array(w * h * 3);
  let x = 12345;
  for (let i = 0; i < px.length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    px[i] = x >>> 24;
  }
  return px;
}

describe("compositeOnWhite: the piece's pixels are never changed", () => {
  it("keeps every pixel the matte marks as the piece exactly as photographed", () => {
    const rgb = picture(64, 48);
    const alpha = new Uint8Array(64 * 48).fill(255);
    expect(compositeOnWhite(rgb, alpha)).toEqual(rgb);
  });

  it("makes background pixels pure white, and only those", () => {
    const rgb = picture(10, 10);
    const alpha = new Uint8Array(100);
    for (let i = 0; i < 100; i++) alpha[i] = i % 2 ? 255 : 0;
    const out = compositeOnWhite(rgb, alpha);
    for (let i = 0; i < 100; i++) {
      const got = Array.from(out.subarray(i * 3, i * 3 + 3));
      expect(got).toEqual(i % 2 ? Array.from(rgb.subarray(i * 3, i * 3 + 3)) : [255, 255, 255]);
    }
  });

  it("blends soft edges (fine links) towards white in proportion", () => {
    const out = compositeOnWhite(new Uint8Array([0, 100, 200]), new Uint8Array([128]));
    expect(Array.from(out)).toEqual([127, 177, 227]);
  });

  it("can blend onto dark grey for the comparison page", () => {
    expect(Array.from(compositeOn(new Uint8Array([200, 200, 200]), new Uint8Array([0]), 24))).toEqual([24, 24, 24]);
  });

  it("refuses a matte of the wrong size", () => {
    expect(() => compositeOnWhite(new Uint8Array(9), new Uint8Array(2))).toThrow();
  });
});

describe("cropFor", () => {
  it("adds a margin around AI fill's box and stays inside the photo", () => {
    expect(cropFor({ x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 }, 1000, 1000)).toEqual({ left: 370, top: 370, width: 260, height: 260 });
    const edge = cropFor({ x0: 0, y0: 0, x1: 0.3, y1: 0.3 }, 1000, 800)!;
    expect(edge.left).toBe(0);
    expect(edge.top).toBe(0);
  });

  it("doesn't crop without a box, or when the box is nearly the whole photo", () => {
    expect(cropFor(null, 1000, 1000)).toBeNull();
    expect(cropFor({ x0: 0.02, y0: 0.02, x1: 0.98, y1: 0.98 }, 1000, 1000)).toBeNull();
  });
});

describe("maskChannel", () => {
  it("reads a cut-out's transparency, or a black-and-white mask", async () => {
    const cutout = await sharp(Buffer.from([10, 20, 30, 0, 10, 20, 30, 255]), { raw: { width: 2, height: 1, channels: 4 } }).png().toBuffer();
    expect(Array.from(await maskChannel(cutout, 2, 1))).toEqual([0, 255]);
    const bw = await sharp(Buffer.from([0, 255]), { raw: { width: 2, height: 1, channels: 1 } }).png().toBuffer();
    expect(Array.from(await maskChannel(bw, 2, 1))).toEqual([0, 255]);
  });
});

describe("whiteVersion", () => {
  it("centres the photo on a white square, keeping the piece's colours", async () => {
    const w = 120, h = 80;
    const rgb = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) rgb.set([200, 150, 40], i * 3); // gold
    const original = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    // Piece in the middle third, background around it.
    const m = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = x >= 40 && x < 80 ? 255 : 0;
    const mask = await sharp(m, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
    const out = await whiteVersion(original, mask, null, true);
    expect(out.width).toBe(out.height);
    const { data, info } = await sharp(out.full).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
    const mid = Math.floor(info.width / 2);
    // JPEG at quality 92 without colour subsampling: within a step or two of the original.
    at(mid, mid).forEach((v, i) => expect(Math.abs(v - [200, 150, 40][i])).toBeLessThanOrEqual(3));
    at(3, 3).forEach((v) => expect(v).toBeGreaterThanOrEqual(252));
  });
});

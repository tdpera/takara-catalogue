import "server-only";
/**
 * Puts a photo on white WITHOUT changing the piece. The matte service only tells us how much of
 * each pixel is the piece (0 = background, 255 = piece); the output is
 *
 *     out = (alpha × original + (255 − alpha) × white) / 255
 *
 * so wherever the matte is solid, the pixel is exactly the original one: metal and stones are
 * never recoloured, sharpened or smoothed. Soft matte edges (fine chain links, filigree gaps)
 * blend into white the way a real white backdrop would. The result is then encoded once as a
 * high-quality JPEG (quality 92, no colour subsampling), like the original upload.
 */
import sharp from "sharp";
import type { PieceBox } from "@/lib/ai/shared";

export const WHITE_MAX_PX = 1600;
export const WHITE_THUMB_PX = 480;

/** The pure blend (unit tested). rgb has 3 bytes per pixel, alpha 1. */
export function compositeOnWhite(rgb: Uint8Array, alpha: Uint8Array): Uint8Array {
  return compositeOn(rgb, alpha, 255);
}

/** The same blend onto any grey (the comparison page also shows a dark one, where a trimmed
 * chain link or a leftover bit of the scale is easy to see). */
export function compositeOn(rgb: Uint8Array, alpha: Uint8Array, bg: number): Uint8Array {
  const n = alpha.length;
  if (rgb.length !== n * 3) throw new Error("size mismatch");
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i < n; i++) {
    const a = alpha[i];
    if (a === 255) {
      out[i * 3] = rgb[i * 3];
      out[i * 3 + 1] = rgb[i * 3 + 1];
      out[i * 3 + 2] = rgb[i * 3 + 2];
    } else if (a === 0) {
      out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = bg;
    } else {
      const w = (255 - a) * bg;
      out[i * 3] = Math.round((a * rgb[i * 3] + w) / 255);
      out[i * 3 + 1] = Math.round((a * rgb[i * 3 + 1] + w) / 255);
      out[i * 3 + 2] = Math.round((a * rgb[i * 3 + 2] + w) / 255);
    }
  }
  return out;
}

export type Rect = { left: number; top: number; width: number; height: number };

/**
 * The area to send to the matte service and keep: the piece's box from AI fill with a wide
 * margin (so the scale's display and edges are left out, and nothing of the piece is cut).
 */
export function cropFor(box: PieceBox | null | undefined, width: number, height: number, margin = 0.15): Rect | null {
  if (!box) return null;
  const bw = (box.x1 - box.x0) * width, bh = (box.y1 - box.y0) * height;
  const pad = Math.max(bw, bh) * margin;
  const left = Math.max(0, Math.floor(box.x0 * width - pad));
  const top = Math.max(0, Math.floor(box.y0 * height - pad));
  const right = Math.min(width, Math.ceil(box.x1 * width + pad));
  const bottom = Math.min(height, Math.ceil(box.y1 * height + pad));
  if (right - left < 32 || bottom - top < 32) return null;
  // Not worth it when the box is most of the photo anyway.
  if ((right - left) * (bottom - top) > 0.9 * width * height) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/** The photo (or its crop) as the matte service gets it. */
export async function serviceInput(original: Buffer, crop: Rect | null): Promise<Buffer> {
  const img = sharp(original).removeAlpha();
  return (crop ? img.extract(crop) : img).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** A matte from the service as one byte per pixel at the given size. Accepts a cut-out with
 * transparency (its alpha is the matte) or a black-and-white mask image. */
export async function maskChannel(mask: Buffer, width: number, height: number): Promise<Uint8Array> {
  const meta = await sharp(mask).metadata();
  let useAlpha = !!meta.hasAlpha;
  if (useAlpha) {
    const stats = await sharp(mask).stats();
    const a = stats.channels[stats.channels.length - 1];
    useAlpha = a.min < 255; // an "alpha" that is opaque everywhere carries no matte
  }
  const base = useAlpha ? sharp(mask).extractChannel("alpha") : sharp(mask).removeAlpha().greyscale();
  const buf = await base.resize(width, height, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
  if (buf.length !== width * height) throw new Error("mask size");
  return new Uint8Array(buf);
}

export type WhiteResult = { full: Buffer; thumb: Buffer; width: number; height: number };

/**
 * The white version of a photo. `crop` is the area the matte was made for (null: the whole
 * photo). Photos are centred on a square white canvas with a small margin, like a product shot;
 * HD 360° frames keep their size (`square: false`) so they line up frame to frame.
 */
export async function whiteVersion(original: Buffer, mask: Buffer, crop: Rect | null, square: boolean): Promise<WhiteResult> {
  const src = sharp(original).removeAlpha().toColourspace("srgb");
  const { data: rgb, info } = await (crop ? src.extract(crop) : src).raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error("expected RGB");
  const alpha = await maskChannel(mask, info.width, info.height);
  const out = compositeOnWhite(new Uint8Array(rgb), alpha);

  let img = sharp(Buffer.from(out), { raw: { width: info.width, height: info.height, channels: 3 } });
  let w = info.width, h = info.height;
  if (square) {
    const side = Math.round(Math.max(w, h) * 1.08);
    const left = Math.floor((side - w) / 2), top = Math.floor((side - h) / 2);
    img = img.extend({ left, right: side - w - left, top, bottom: side - h - top, background: { r: 255, g: 255, b: 255 } });
    w = h = side;
  }
  if (Math.max(w, h) > WHITE_MAX_PX) {
    // Only ever made smaller, as the phone does with every photo.
    const s = WHITE_MAX_PX / Math.max(w, h);
    w = Math.round(w * s);
    h = Math.round(h * s);
    img = sharp(await img.png().toBuffer()).resize(w, h, { kernel: "lanczos3" });
  }
  const full = await img.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
  const thumb = await sharp(full).resize(WHITE_THUMB_PX, WHITE_THUMB_PX, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return { full, thumb, width: w, height: h };
}

/** The cut-out on a dark grey, for checking edges on the comparison page (never shown to customers). */
export async function darkPreview(original: Buffer, mask: Buffer): Promise<Buffer> {
  const { data: rgb, info } = await sharp(original).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const alpha = await maskChannel(mask, info.width, info.height);
  const out = compositeOn(new Uint8Array(rgb), alpha, 24);
  return sharp(Buffer.from(out), { raw: { width: info.width, height: info.height, channels: 3 } })
    .resize(WHITE_MAX_PX, WHITE_MAX_PX, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
}

/**
 * Turns a Gaussian-splat .ply (what reconstruction services return, often 50-150 MB) into a
 * compact .splat file a phone can load (32 bytes a splat):
 *   - keeps the most visible splats (size × opacity), at most `max` of them;
 *   - centres the piece and scales it to about 1 unit, so the viewer can frame any piece the
 *     same way;
 *   - drops view-dependent colour (spherical harmonics beyond the base colour): that keeps the
 *     file ~8× smaller, at the cost of some of gold's changing sheen. A pilot finding to check.
 * Pure (no I/O), unit tested.
 *
 * .splat layout per splat: position float32×3, scale float32×3, colour RGBA uint8×4,
 * rotation uint8×4 (quaternion w,x,y,z mapped from -1..1 to 0..255).
 */
const SH_C0 = 0.28209479177387814;
const TYPES: Record<string, { size: number; read: (v: DataView, o: number) => number }> = {
  float: { size: 4, read: (v, o) => v.getFloat32(o, true) },
  float32: { size: 4, read: (v, o) => v.getFloat32(o, true) },
  double: { size: 8, read: (v, o) => v.getFloat64(o, true) },
  float64: { size: 8, read: (v, o) => v.getFloat64(o, true) },
  uchar: { size: 1, read: (v, o) => v.getUint8(o) },
  uint8: { size: 1, read: (v, o) => v.getUint8(o) },
  char: { size: 1, read: (v, o) => v.getInt8(o) },
  int8: { size: 1, read: (v, o) => v.getInt8(o) },
  short: { size: 2, read: (v, o) => v.getInt16(o, true) },
  int16: { size: 2, read: (v, o) => v.getInt16(o, true) },
  ushort: { size: 2, read: (v, o) => v.getUint16(o, true) },
  uint16: { size: 2, read: (v, o) => v.getUint16(o, true) },
  int: { size: 4, read: (v, o) => v.getInt32(o, true) },
  int32: { size: 4, read: (v, o) => v.getInt32(o, true) },
  uint: { size: 4, read: (v, o) => v.getUint32(o, true) },
  uint32: { size: 4, read: (v, o) => v.getUint32(o, true) },
};
const NEEDED = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"];

export class SplatError extends Error {}

export type PlySplats = { count: number; get: (i: number, prop: string) => number };

/** Reads a binary little-endian Gaussian-splat .ply. */
export function readPly(bytes: Uint8Array): PlySplats {
  const headEnd = findHeaderEnd(bytes);
  const header = new TextDecoder().decode(bytes.subarray(0, headEnd));
  const lines = header.split(/\r?\n/);
  if (lines[0] !== "ply") throw new SplatError("not a .ply file");
  if (!lines.some((l) => l.startsWith("format binary_little_endian"))) throw new SplatError("only binary little-endian .ply is supported");
  let count = 0;
  let inVertex = false;
  const props: { name: string; type: string; offset: number }[] = [];
  let stride = 0;
  for (const l of lines) {
    const w = l.trim().split(/\s+/);
    if (w[0] === "element") {
      inVertex = w[1] === "vertex";
      if (inVertex) count = Number(w[2]);
      else if (props.length) break; // only the vertex element is read; it comes first
    } else if (w[0] === "property" && inVertex) {
      if (w[1] === "list") throw new SplatError("unexpected list property");
      const t = TYPES[w[1]];
      if (!t) throw new SplatError(`unknown type ${w[1]}`);
      props.push({ name: w[2], type: w[1], offset: stride });
      stride += t.size;
    }
  }
  const byName = new Map(props.map((p) => [p.name, p]));
  for (const n of NEEDED) if (!byName.has(n)) throw new SplatError(`missing ${n}`);
  if (!Number.isInteger(count) || count <= 0) throw new SplatError("no splats");
  if (headEnd + count * stride > bytes.length) throw new SplatError("file is cut short");
  const view = new DataView(bytes.buffer, bytes.byteOffset + headEnd, count * stride);
  return {
    count,
    get(i, prop) {
      const p = byName.get(prop)!;
      return TYPES[p.type].read(view, i * stride + p.offset);
    },
  };
}

function findHeaderEnd(b: Uint8Array): number {
  const marker = new TextEncoder().encode("end_header");
  const limit = Math.min(b.length, 64 * 1024);
  outer: for (let i = 0; i < limit - marker.length; i++) {
    for (let k = 0; k < marker.length; k++) if (b[i + k] !== marker[k]) continue outer;
    let j = i + marker.length;
    if (b[j] === 0x0d) j++;
    if (b[j] === 0x0a) return j + 1;
  }
  throw new SplatError("no end_header");
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clamp8 = (x: number) => Math.max(0, Math.min(255, Math.round(x)));

function percentile(values: Float64Array, p: number): number {
  const s = Float64Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
}

/** .ply → .splat, keeping the `max` most visible splats, centred and scaled to ~1 unit. */
export function plyToSplat(bytes: Uint8Array, max = 300_000): { splat: Uint8Array; count: number; total: number } {
  const ply = readPly(bytes);
  const n = ply.count;
  // Importance: how much of the picture a splat covers.
  const importance = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    importance[i] = Math.exp(ply.get(i, "scale_0") + ply.get(i, "scale_1") + ply.get(i, "scale_2")) * sigmoid(ply.get(i, "opacity"));
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => importance[b] - importance[a]).slice(0, max);

  // Centre on the visible splats (median, robust to stray background splats) and scale so 90%
  // of them sit within about 1 unit.
  const solid = order.filter((i) => sigmoid(ply.get(i, "opacity")) > 0.5);
  const basis = solid.length > 50 ? solid : order;
  const med = (axis: string) => percentile(Float64Array.from(basis, (i) => ply.get(i, axis)), 0.5);
  const c = [med("x"), med("y"), med("z")];
  const dist = Float64Array.from(basis, (i) => Math.hypot(ply.get(i, "x") - c[0], ply.get(i, "y") - c[1], ply.get(i, "z") - c[2]));
  const r = percentile(dist, 0.9) || 1;
  const k = 1 / r;

  const out = new Uint8Array(order.length * 32);
  const f = new Float32Array(out.buffer);
  for (let j = 0; j < order.length; j++) {
    const i = order[j];
    const base = j * 8;
    f[base] = (ply.get(i, "x") - c[0]) * k;
    f[base + 1] = (ply.get(i, "y") - c[1]) * k;
    f[base + 2] = (ply.get(i, "z") - c[2]) * k;
    f[base + 3] = Math.exp(ply.get(i, "scale_0")) * k;
    f[base + 4] = Math.exp(ply.get(i, "scale_1")) * k;
    f[base + 5] = Math.exp(ply.get(i, "scale_2")) * k;
    const o = j * 32 + 24;
    out[o] = clamp8((0.5 + SH_C0 * ply.get(i, "f_dc_0")) * 255);
    out[o + 1] = clamp8((0.5 + SH_C0 * ply.get(i, "f_dc_1")) * 255);
    out[o + 2] = clamp8((0.5 + SH_C0 * ply.get(i, "f_dc_2")) * 255);
    out[o + 3] = clamp8(sigmoid(ply.get(i, "opacity")) * 255);
    const q = [ply.get(i, "rot_0"), ply.get(i, "rot_1"), ply.get(i, "rot_2"), ply.get(i, "rot_3")];
    const qn = Math.hypot(...q) || 1;
    for (let a = 0; a < 4; a++) out[o + 4 + a] = clamp8((q[a] / qn) * 128 + 128);
  }
  return { splat: out, count: order.length, total: n };
}

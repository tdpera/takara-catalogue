import { describe, expect, it } from "vitest";
import { plyToSplat, readPly, SplatError } from "./splat";

const PROPS = ["x", "y", "z", "nx", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"];

/** A binary Gaussian-splat .ply like the reconstruction services return. */
function ply(splats: Record<string, number>[]): Uint8Array {
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${splats.length}\n${PROPS.map((p) => `property float ${p}`).join("\n")}\nend_header\n`;
  const h = new TextEncoder().encode(head);
  const out = new Uint8Array(h.length + splats.length * PROPS.length * 4);
  out.set(h);
  const v = new DataView(out.buffer, h.length);
  splats.forEach((s, i) => PROPS.forEach((p, k) => v.setFloat32((i * PROPS.length + k) * 4, s[p] ?? 0, true)));
  return out;
}

const splat = (x: number, y: number, z: number, extra: Record<string, number> = {}) => ({
  x, y, z, f_dc_0: 0, f_dc_1: 0, f_dc_2: 0, opacity: 3, scale_0: -3, scale_1: -3, scale_2: -3, rot_0: 1, ...extra,
});

describe("readPly", () => {
  it("reads the properties a splat needs", () => {
    const p = readPly(ply([splat(1, 2, 3)]));
    expect(p.count).toBe(1);
    expect(p.get(0, "y")).toBe(2);
  });

  it("refuses text .ply files and files that are cut short", () => {
    expect(() => readPly(new TextEncoder().encode("ply\nformat ascii 1.0\nelement vertex 1\nend_header\n"))).toThrow(SplatError);
    const whole = ply([splat(0, 0, 0), splat(1, 1, 1)]);
    expect(() => readPly(whole.subarray(0, whole.length - 10))).toThrow(/cut short/);
  });
});

describe("plyToSplat", () => {
  it("writes 32 bytes a splat, centred and scaled to about one unit", () => {
    const pts = Array.from({ length: 101 }, (_, i) => splat(10 + Math.cos(i) * 5, 20 + Math.sin(i) * 5, 30));
    const out = plyToSplat(ply(pts));
    expect(out.count).toBe(101);
    expect(out.splat.byteLength).toBe(101 * 32);
    const f = new Float32Array(out.splat.buffer);
    let maxR = 0, sx = 0;
    for (let j = 0; j < out.count; j++) {
      maxR = Math.max(maxR, Math.hypot(f[j * 8], f[j * 8 + 1], f[j * 8 + 2]));
      sx += f[j * 8];
    }
    expect(Math.abs(sx / out.count)).toBeLessThan(0.2);
    expect(maxR).toBeGreaterThan(0.8);
    expect(maxR).toBeLessThan(1.3);
  });

  it("keeps the most visible splats when over the limit", () => {
    const pts = [splat(0, 0, 0, { scale_0: 1, scale_1: 1, scale_2: 1 }), ...Array.from({ length: 9 }, (_, i) => splat(i, i, i, { opacity: -4 }))];
    const out = plyToSplat(ply(pts), 3);
    expect(out.count).toBe(3);
    expect(out.total).toBe(10);
    // The big, solid splat comes first: full opacity byte.
    expect(out.splat[24 + 3]).toBeGreaterThan(240);
  });

  it("turns the base colour and rotation into bytes", () => {
    const out = plyToSplat(ply([splat(0, 0, 0, { f_dc_0: 1.7724538509055159 })]));
    const o = 24;
    expect(out.splat[o]).toBe(255); // 0.5 + 0.282 × 1.77 = 1.0
    expect(out.splat[o + 1]).toBe(128);
    expect(out.splat[o + 4]).toBe(255); // w = 1
    expect(out.splat[o + 5]).toBe(128);
  });
});

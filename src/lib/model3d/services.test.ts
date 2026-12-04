import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { plyFromZip } from "./services";

/** A minimal zip: each entry stored (method 0) or deflated (method 8). */
function zip(entries: { name: string; data: Uint8Array; deflate?: boolean }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const body = e.deflate ? new Uint8Array(deflateRawSync(e.data)) : e.data;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, e.deflate ? 8 : 0, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const c = new Uint8Array(46 + name.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, e.deflate ? 8 : 0, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    c.set(name, 46);
    parts.push(local, body);
    central.push(c);
    offset += local.length + body.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let p = 0;
  for (const a of all) {
    out.set(a, p);
    p += a.length;
  }
  return out;
}

describe("plyFromZip (KIRI's download)", () => {
  const ply = new TextEncoder().encode("ply\nformat binary_little_endian 1.0\n".repeat(20));

  it("finds the .ply among other files, stored or deflated", () => {
    expect(plyFromZip(zip([{ name: "readme.txt", data: new Uint8Array([1, 2]) }, { name: "model/point_cloud.ply", data: ply }]))).toEqual(ply);
    expect(plyFromZip(zip([{ name: "scene.PLY", data: ply, deflate: true }]))).toEqual(ply);
  });

  it("says so when there's no .ply or it isn't a zip", () => {
    expect(() => plyFromZip(zip([{ name: "a.obj", data: ply }]))).toThrow(/no \.ply/);
    expect(() => plyFromZip(new Uint8Array(100))).toThrow(/not a zip/);
  });
});

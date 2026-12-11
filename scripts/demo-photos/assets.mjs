// The rendered demo pictures (scripts/demo-photos/render.mjs): read one by its path inside out/,
// and the manifest that lists every file (kind, role, size, sprite layout). Read only when the
// demo shop is built, so importing the demo loader elsewhere (e.g. to delete a shop's files)
// doesn't need these files. Paths are from the project root: that's where scripts run from, and
// where Vercel puts the files next.config.ts traces for the demo button's pages.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const OUT = ["scripts", "demo-photos", "out"];
const dir = () => join(process.cwd(), ...OUT);

/** Bytes of a rendered file, e.g. demoAsset("ring.jpg") or demoAsset("spin-ring/07.jpg"). */
export function demoAsset(relPath) {
  return readFileSync(join(dir(), relPath));
}

let cached = null;
export function demoManifest() {
  if (!cached) {
    const file = join(dir(), "manifest.json");
    if (!existsSync(file)) throw new Error(`Demo pictures not found at ${file} (run from the project root).`);
    cached = JSON.parse(readFileSync(file, "utf8"));
  }
  return cached;
}

#!/usr/bin/env node
// Photo-quality demo pictures of the 10 demo pieces (scripts/demo-shop.mjs), rendered offline
// with three.js in headless Chromium (software WebGL: slow but exact and repeatable).
//
//   node scripts/demo-photos/render.mjs                         everything into scripts/demo-photos/out/
//   node scripts/demo-photos/render.mjs --preview kada,ring,chain,bridal --size 800
//                                                               main stills only, into the scratch preview folder
//   options: --out <dir> (preview folder), --white (previews also on white), --gl lavapipe|swiftshader
//
// Every image is rendered at twice its size and scaled down (supersampling, on top of 4× MSAA).
// Per piece: <kind>.jpg (1600, studio sweep), <kind>-white.jpg (1600, #ffffff), 480 px thumbs;
// close-ups <kind>-<part>[-white].jpg; for 360° pieces a 24-frame sprite (6×4 cells of 360 px, and
// 120 px) on white plus 72 HD frames (1080 px) in spin-<kind>/NN.jpg, HD frame 3i = sprite frame i.
// manifest.json lists every file. assets.mjs reads them for the demo shop.
import { chromium } from "playwright";
import sharp from "sharp";
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const argv = process.argv.slice(2);
const arg = (k, d) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : d;
};
const flag = (k) => argv.includes(k);

// Kept in step with PIECES in scripts/demo-shop.mjs (checked below when that file loads).
const KINDS = {
  bangle: { karat: 22, spin: true },
  ring: { karat: 21, spin: true },
  chain: { karat: 22 },
  necklace: { karat: 22 },
  earrings: { karat: 18 },
  pendant: { karat: 21 },
  bracelet: { karat: 18 },
  set: { karat: 22 },
  "baby-bangle": { karat: 24 },
  signet: { karat: 22 },
};
const ALIAS = { kada: "bangle", solitaire: "ring", bridal: "set", jhumka: "earrings", temple: "necklace", baby: "baby-bangle", italian: "bracelet" };

const OUT = join(here, "out");
const PREVIEW_DIR = "/tmp/claude-0/-home-user/bbbfd16a-6895-5664-bac6-015ab3f73442/scratchpad/demo-preview";
const MAIN = 1600, THUMB = 480, HD = 1080, CELL = 360, SMALL = 120, SPIN_FRAMES = 24, HD_FRAMES = 72, COLS = 6;
const Q = { main: 86, thumb: 82, hd: 80, sprite: 84 };

const preview = arg("--preview", null);
const previewSize = Number(arg("--size", "800"));
const gl = arg("--gl", null);

async function checkPieces() {
  try {
    const { PIECES } = await import("../demo-shop.mjs");
    for (const p of PIECES) {
      const k = KINDS[p.art];
      if (!k) console.warn(`! demo-shop piece "${p.art}" has no render`);
      else if (k.karat !== p.karat || !!k.spin !== !!p.spin) console.warn(`! ${p.art}: demo-shop says ${p.karat}K spin=${!!p.spin}, renderer has ${k.karat}K spin=${!!k.spin}`);
    }
  } catch {
    /* demo-shop may itself read our output; the table above is the source then */
  }
}

// ------------------------------------------------------------------ browser

const ORIGIN = "http://demo-photos.local";
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".json": "application/json" };
const INDEX = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script>addEventListener("error", (e) => { window.__err = String(e.message); });</script>
</head><body style="margin:0;background:#000"><canvas id="c" width="64" height="64"></canvas>
<script type="module">
import { Studio } from "/page/studio.js";
import { PIECES } from "/page/pieces.js";
const studio = (window.studio = new Studio(document.getElementById("c")));
let def = null, spinCam = null;
window.api = {
  kinds: () => Object.keys(PIECES),
  info: (kind) => ({ closeups: Object.keys(PIECES[kind]?.closeups ?? {}), spin: !!PIECES[kind]?.spinView }),
  load(kind) {
    def = PIECES[kind];
    if (!def) throw new Error("no model for " + kind);
    const t0 = performance.now();
    studio.setPiece(def.build(studio));
    spinCam = null;
    return Math.round(performance.now() - t0);
  },
  shot(view, S, backdrops) {
    const v = view === "main" ? def.view : def.closeups[view];
    return studio.render(studio.frame(v), S, { backdrops, ...(def.look ?? {}), ...(v.look ?? {}) });
  },
  spin(angle, S) {
    if (!spinCam) spinCam = studio.frame(def.spinView, Array.from({ length: ${HD_FRAMES} }, (_, i) => (i / ${HD_FRAMES}) * Math.PI * 2));
    return studio.render(spinCam, S, { angle, backdrops: ["white"], shadow: { white: 0.22 }, ...(def.look ?? {}) }).white;
  },
};
window.ready = true;
</script></body></html>`;

async function openStudio() {
  const env = { ...process.env };
  if (gl) env.CHROMIUM_WEBGL_RENDERER = gl === "swiftshader" ? "swiftshader-llvm-fast" : gl;
  const browser = await chromium.launch({ env, args: ["--ignore-gpu-blocklist", "--disable-gpu-watchdog", "--enable-unsafe-swiftshader", "--js-flags=--max-old-space-size=8192"] });
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
  page.setDefaultTimeout(0);
  page.on("console", (m) => {
    if (!m.text().includes("GPU stall")) console.log(`  [page ${m.type()}] ${m.text()}`);
  });
  page.on("pageerror", (e) => console.log("  [page error]", e.message));
  await page.route(ORIGIN + "/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/" || path === "/index.html") return route.fulfill({ body: INDEX, contentType: "text/html" });
    let file = null;
    if (path.startsWith("/three/")) file = join(root, "node_modules", "three", path.slice(7));
    else if (path.startsWith("/page/")) file = join(here, "page", path.slice(6));
    if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
  });
  await page.goto(ORIGIN + "/index.html");
  await page.waitForFunction(() => window.ready === true || window.__err, null, { timeout: 120000 });
  const err = await page.evaluate(() => window.__err);
  if (err) throw new Error("studio page failed: " + err);
  const renderer = await page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c.getExtension("WEBGL_debug_renderer_info");
    return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?";
  });
  console.log("WebGL:", renderer);
  return { browser, page };
}

const png = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
const jpeg = (img, size, quality) => sharp(img).resize(size, size, { kernel: "lanczos3" }).jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();

// ------------------------------------------------------------------ preview

async function runPreview() {
  const kinds = preview.split(",").map((k) => ALIAS[k.trim()] ?? k.trim());
  const dir = arg("--out", PREVIEW_DIR);
  mkdirSync(dir, { recursive: true });
  const { browser, page } = await openStudio();
  const views = (arg("--views", "main") || "main").split(",");
  for (const kind of kinds) {
    const t0 = Date.now();
    const ms = await page.evaluate((k) => window.api.load(k), kind);
    for (const view of views) {
      const info = await page.evaluate((k) => window.api.info(k), kind);
      if (view !== "main" && !info.closeups.includes(view)) continue;
      const bds = flag("--white") ? ["studio", "white"] : ["studio"];
      const res = await page.evaluate(([v, S, b]) => window.api.shot(v, S, b), [view, previewSize * 2, bds]);
      const name = view === "main" ? kind : `${kind}-${view}`;
      if (process.env.DEBUG_STUDIO) console.log(await page.evaluate(() => { const s = window.studio, gl = s.renderer.getContext(); const px = new Uint8Array(4 * 64); gl.readPixels(0, s.canvas.height / 2, 64, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const d = s.canvas.toDataURL(); return { px: Array.from(px.slice(0, 64)).join(','), dl: d.length, dh: d.slice(5000, 5040), lost: gl.isContextLost(), err: gl.getError(), kids: s.scene.children[0].children[0].children.length, w: s.canvas.width, calls: s.renderer.info.render.calls, tris: s.renderer.info.render.triangles }; }));
      writeFileSync(join(dir, `${name}.jpg`), await jpeg(png(res.studio), previewSize, 90));
      if (res.white) writeFileSync(join(dir, `${name}-white.jpg`), await jpeg(png(res.white), previewSize, 90));
      console.log(`${name}: build ${ms} ms, total ${((Date.now() - t0) / 1000).toFixed(1)} s → ${join(dir, name + ".jpg")}`);
    }
    if (flag("--spin-test")) {
      for (const a of [0, 1, 2]) {
        const w = await page.evaluate(([ang, S]) => window.api.spin(ang, S), [(a / 12) * Math.PI * 2, 720]);
        writeFileSync(join(dir, `${kind}-spin${a}.jpg`), await jpeg(png(w), 360, 90));
      }
    }
  }
  await browser.close();
}

// ------------------------------------------------------------------ full render

async function runFull() {
  await checkPieces();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const files = [];
  const put = (rel, buf, meta) => {
    mkdirSync(dirname(join(OUT, rel)), { recursive: true });
    writeFileSync(join(OUT, rel), buf);
    files.push({ path: rel, bytes: buf.length, ...meta });
  };
  const { browser, page } = await openStudio();
  const t00 = Date.now();
  for (const [kind, spec] of Object.entries(KINDS)) {
    const t0 = Date.now();
    await page.evaluate((k) => window.api.load(k), kind);
    const info = await page.evaluate((k) => window.api.info(k), kind);
    const still = async (view, name, role) => {
      const res = await page.evaluate(([v, S]) => window.api.shot(v, S, ["studio", "white"]), [view, MAIN * 2]);
      const a = png(res.studio), b = png(res.white);
      put(`${name}.jpg`, await jpeg(a, MAIN, Q.main), { kind, role, width: MAIN, height: MAIN });
      put(`${name}-thumb.jpg`, await jpeg(a, THUMB, Q.thumb), { kind, role: role === "main" ? "thumb" : `${role}-thumb`, width: THUMB, height: THUMB });
      put(`${name}-white.jpg`, await jpeg(b, MAIN, Q.main), { kind, role: role === "main" ? "white" : `${role}-white`, width: MAIN, height: MAIN });
      put(`${name}-white-thumb.jpg`, await jpeg(b, THUMB, Q.thumb), { kind, role: role === "main" ? "white-thumb" : `${role}-white-thumb`, width: THUMB, height: THUMB });
    };
    await still("main", kind, "main");
    for (const part of info.closeups) await still(part, `${kind}-${part}`, `closeup:${part}`);
    if (spec.spin) {
      const cells = [], small = [];
      for (let i = 0; i < HD_FRAMES; i++) {
        const w = png(await page.evaluate(([a, S]) => window.api.spin(a, S), [(i / HD_FRAMES) * Math.PI * 2, HD * 2]));
        const hd = await sharp(w).resize(HD, HD, { kernel: "lanczos3" }).toBuffer();
        put(`spin-${kind}/${String(i).padStart(2, "0")}.jpg`, await sharp(hd).jpeg({ quality: Q.hd, mozjpeg: true }).toBuffer(), {
          kind, role: "hd", width: HD, height: HD, frame: i, frames: HD_FRAMES, cell_px: HD,
        });
        if (i % 3 === 0) {
          cells.push(await sharp(w).resize(CELL, CELL, { kernel: "lanczos3" }).png().toBuffer());
          small.push(await sharp(w).resize(SMALL, SMALL, { kernel: "lanczos3" }).png().toBuffer());
        }
        if (i % 12 === 11) console.log(`  ${kind} spin ${i + 1}/${HD_FRAMES}`);
      }
      const rows = Math.ceil(SPIN_FRAMES / COLS);
      const sheet = async (list, cell, quality) =>
        sharp({ create: { width: COLS * cell, height: rows * cell, channels: 3, background: "#ffffff" } })
          .composite(list.map((input, i) => ({ input, left: (i % COLS) * cell, top: Math.floor(i / COLS) * cell })))
          .jpeg({ quality, mozjpeg: true })
          .toBuffer();
      const meta = { kind, frames: SPIN_FRAMES, columns: COLS, rows };
      put(`spin-${kind}.jpg`, await sheet(cells, CELL, Q.sprite), { ...meta, role: "sprite", width: COLS * CELL, height: rows * CELL, cell_px: CELL });
      put(`spin-${kind}-small.jpg`, await sheet(small, SMALL, Q.sprite), { ...meta, role: "sprite-small", width: COLS * SMALL, height: rows * SMALL, cell_px: SMALL });
    }
    console.log(`${kind}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await browser.close();
  const total = files.reduce((s, f) => s + f.bytes, 0);
  const manifest = {
    note: "Rendered by scripts/demo-photos/render.mjs. Sprites: 24 frames, 6 columns × 4 rows, JPEG; HD frame 3i is sprite frame i.",
    generated: new Date().toISOString(),
    total_bytes: total,
    files: files.map(({ path, kind, role, width, height, bytes, ...rest }) => ({ path, kind, role, width, height, bytes, type: "image/jpeg", ...rest })),
  };
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
  console.log(`${files.length} files, ${(total / 1048576).toFixed(2)} MB in ${OUT} (${((Date.now() - t00) / 60000).toFixed(1)} min)`);
  if (total > 15 * 1048576) console.warn("! over the 15 MB budget: lower Q in render.mjs");
}

if (preview) await runPreview();
else await runFull();

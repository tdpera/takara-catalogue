// Local stand-in for the outside image services, for the browser suites:
//   Replicate (BiRefNet matte, vid2scene 3D model) and Photoroom (matte).
// Mattes: an ellipse covering the middle of the photo, white = piece. 3D: a small sphere of gold
// splats as a binary .ply. Requests are logged to mock-services.jsonl (sizes only).
const http = require("http");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const PORT = 4011;
const BASE = `http://127.0.0.1:${PORT}`;
const LOG = path.join(process.env.E2E_TMP || path.join(__dirname, ".tmp"), "mock-services.jsonl");
const log = (o) => fs.appendFileSync(LOG, JSON.stringify(o) + "\n");
const BIREFNET = "f74986db0355b58403ed20963af156525e2891ea3c2d499bfbfb2a28cd87c5d7";
const VID2SCENE = "vid2scene-e2e";
let polls = 0;

async function mask(w = 256, h = 256, alpha = false) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="black"/><ellipse cx="${w / 2}" cy="${h / 2}" rx="${w * 0.3}" ry="${h * 0.3}" fill="white"/></svg>`;
  const grey = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer();
  if (!alpha) return sharp(grey, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
  // Photoroom's "alpha" output: a cut-out whose transparency is the matte.
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([128, 128, 128, grey[i]], i * 4);
  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function ply(n = 3000) {
  const props = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"];
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${props.map((p) => `property float ${p}`).join("\n")}\nend_header\n`);
  const body = Buffer.alloc(n * props.length * 4);
  for (let i = 0; i < n; i++) {
    const t = Math.acos(1 - (2 * (i + 0.5)) / n), f = Math.PI * (1 + Math.sqrt(5)) * i;
    const v = [3 + Math.sin(t) * Math.cos(f), 1 + Math.sin(t) * Math.sin(f), -2 + Math.cos(t), 1.2, 0.6, -0.9, 4, -3.5, -3.5, -3.5, 1, 0, 0, 0];
    v.forEach((x, k) => body.writeFloatLE(x, (i * props.length + k) * 4));
  }
  return Buffer.concat([head, body]);
}

const json = (res, status, obj) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
};

http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const body = Buffer.concat(chunks);
    const url = req.url || "";
    try {
      if (url.startsWith("/files/mask.png")) {
        res.writeHead(200, { "content-type": "image/png" });
        return res.end(await mask());
      }
      if (url.startsWith("/files/model.ply")) {
        res.writeHead(200, { "content-type": "application/octet-stream" });
        return res.end(ply());
      }
      if (url === "/v1/models/kfarr/vid2scene") return json(res, 200, { latest_version: { id: VID2SCENE } });
      if (url === "/v1/predictions" && req.method === "POST") {
        if (!/^Bearer r8_e2e/.test(req.headers.authorization || "")) return json(res, 401, { detail: "bad token" });
        const p = JSON.parse(body.toString() || "{}");
        log({ service: "replicate", version: p.version, inputKeys: Object.keys(p.input || {}), bytes: body.length });
        if (p.version === BIREFNET) return json(res, 201, { id: "m1", status: "succeeded", output: `${BASE}/files/mask.png` });
        if (p.version === VID2SCENE) {
          polls = 0;
          return json(res, 201, { id: "pred3d", status: "starting", urls: { get: `${BASE}/v1/predictions/pred3d` } });
        }
        return json(res, 422, { detail: "unknown version" });
      }
      if (url === "/v1/predictions/pred3d") {
        // Running for the first check, done on the next.
        polls++;
        return json(res, 200, polls < 2
          ? { id: "pred3d", status: "processing" }
          : { id: "pred3d", status: "succeeded", output: `${BASE}/files/model.ply`, metrics: { predict_time: 600 } });
      }
      if (url === "/v1/segment" && req.method === "POST") {
        if (req.headers["x-api-key"] !== "e2e-photoroom") return json(res, 401, { error: "bad key" });
        log({ service: "photoroom", bytes: body.length, alphaOnly: body.includes("alpha") });
        res.writeHead(200, { "content-type": "image/png" });
        return res.end(await mask(256, 256, true));
      }
      json(res, 404, { detail: "not found" });
    } catch (e) {
      json(res, 500, { detail: String(e) });
    }
  });
}).listen(PORT, () => console.log(`mock services on ${PORT}`));

import "server-only";
/**
 * The two matte services Takara can use. Each takes a photo and returns a matte (which pixels
 * are the piece); see composite.ts for how the white version is made from it. Keys are read
 * from the server environment only.
 *
 *   birefnet:  BiRefNet (open source, MIT) hosted on Replicate. REPLICATE_API_TOKEN.
 *   photoroom: Photoroom's Remove Background API, asked for the mask only. PHOTOROOM_API_KEY.
 *
 * REPLICATE_BASE_URL and PHOTOROOM_BASE_URL exist for the automated tests (a local stand-in).
 */
import type { WhiteProvider } from "./config";

/** What one photo costs, in US dollars (estimates from the services' price lists, Dec 2026). */
export const COST_PER_IMAGE: Record<WhiteProvider, number> = { birefnet: 0.0005, photoroom: 0.02 };

// men1scus/birefnet on Replicate. Pinned, so a model update can't change results unannounced.
const BIREFNET_VERSION = process.env.BIREFNET_VERSION || "f74986db0355b58403ed20963af156525e2891ea3c2d499bfbfb2a28cd87c5d7";

/** Why a service call failed: config (key missing or refused: stop), busy (try later), image (this photo can't be done). */
export class WhiteError extends Error {
  constructor(public kind: "config" | "busy" | "image", detail: string) {
    super(detail);
  }
}

function classify(status: number, where: string): WhiteError {
  if (status === 401 || status === 403 || status === 402) return new WhiteError("config", `${where} ${status}`);
  if (status === 400 || status === 413 || status === 415 || status === 422) return new WhiteError("image", `${where} ${status}`);
  return new WhiteError("busy", `${where} ${status}`);
}

async function timed(url: string, init: RequestInit, ms: number, where: string): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    throw new WhiteError("busy", `${where}: ${(e as Error).name}`);
  }
}

/** The first http(s) URL in a Replicate output (a string, a list, or an object of them). */
export function firstUrl(output: unknown): string | null {
  if (typeof output === "string") return /^https?:\/\//.test(output) ? output : null;
  if (Array.isArray(output)) {
    for (const o of output) {
      const u = firstUrl(o);
      if (u) return u;
    }
    return null;
  }
  if (output && typeof output === "object") {
    for (const v of Object.values(output)) {
      const u = firstUrl(v);
      if (u) return u;
    }
  }
  return null;
}

type Prediction = { id?: string; status?: string; output?: unknown; error?: unknown; urls?: { get?: string } };

/** Runs a Replicate model and returns its output, waiting up to `ms`. */
export async function replicateRun(version: string, input: Record<string, unknown>, ms: number): Promise<unknown> {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) throw new WhiteError("config", "REPLICATE_API_TOKEN not set");
  const base = process.env.REPLICATE_BASE_URL || "https://api.replicate.com";
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json", prefer: `wait=${Math.min(60, Math.floor(ms / 1000))}` };
  const started = Date.now();
  const res = await timed(`${base}/v1/predictions`, { method: "POST", headers, body: JSON.stringify({ version, input }) }, ms, "replicate");
  if (!res.ok) throw classify(res.status, "replicate");
  let p = (await res.json()) as Prediction;
  while (p.status !== "succeeded") {
    if (p.status === "failed" || p.status === "canceled") throw new WhiteError("image", `replicate ${p.status}: ${String(p.error ?? "").slice(0, 200)}`);
    if (!p.urls?.get || Date.now() - started > ms) throw new WhiteError("busy", "replicate: still running");
    await new Promise((r) => setTimeout(r, 1000));
    const g = await timed(p.urls.get.replace("https://api.replicate.com", base), { headers: { authorization: `Bearer ${token}` } }, 15_000, "replicate");
    if (!g.ok) throw classify(g.status, "replicate");
    p = (await g.json()) as Prediction;
  }
  return p.output;
}

async function download(url: string, where: string): Promise<Buffer> {
  const r = await timed(url, {}, 30_000, where);
  if (!r.ok) throw new WhiteError("busy", `${where} download ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function birefnet(image: Buffer): Promise<Buffer> {
  const output = await replicateRun(BIREFNET_VERSION, { image: `data:image/jpeg;base64,${image.toString("base64")}` }, 50_000);
  const url = firstUrl(output);
  if (!url) throw new WhiteError("image", "birefnet: no output");
  return download(url, "birefnet");
}

async function photoroom(image: Buffer): Promise<Buffer> {
  const key = process.env.PHOTOROOM_API_KEY;
  if (!key) throw new WhiteError("config", "PHOTOROOM_API_KEY not set");
  const base = process.env.PHOTOROOM_BASE_URL || "https://sdk.photoroom.com";
  const form = new FormData();
  form.set("image_file", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "photo.jpg");
  form.set("channels", "alpha"); // the mask only: we never use their pixels
  form.set("format", "png");
  const res = await timed(`${base}/v1/segment`, { method: "POST", headers: { "x-api-key": key }, body: form }, 50_000, "photoroom");
  if (!res.ok) throw classify(res.status, "photoroom");
  return Buffer.from(await res.arrayBuffer());
}

/** The matte for one photo (a PNG: a cut-out with transparency, or a black-and-white mask). */
export async function matte(provider: WhiteProvider, image: Buffer): Promise<Buffer> {
  return provider === "birefnet" ? birefnet(image) : photoroom(image);
}

import "server-only";
/**
 * The 3D model pilot's services: each rebuilds a Gaussian splat from the stored turntable video.
 * Jobs take minutes, so they are started, then checked when someone opens the piece.
 *
 *   vid2scene: kfarr/vid2scene on Replicate (an orbit video → one .ply). REPLICATE_API_TOKEN.
 *   kiri:      KIRI Engine's 3DGS API with its own object masking (handles a turntable's still
 *              background). KIRI_API_KEY. Its API is marked as testing by KIRI: the endpoint
 *              paths below follow its docs (Dec 2026) and are part of what the pilot checks.
 *
 * REPLICATE_BASE_URL and KIRI_API_BASE exist for the automated tests (a local stand-in).
 */
import { inflateRawSync } from "node:zlib";
import { firstUrl } from "@/lib/white/providers";

export type Model3dService = "vid2scene" | "kiri";
export type JobState = { status: "running" } | { status: "ok"; plyUrl?: string; zipUrl?: string; seconds?: number } | { status: "failed"; error: string };

export class ServiceError extends Error {
  constructor(public kind: "config" | "busy" | "input", detail: string) {
    super(detail);
  }
}

/** Replicate's GPU time, per second (A100-class estimate; the pilot records the real seconds). */
const REPLICATE_USD_PER_S = 0.0014;
/** KIRI bills one credit per job; about this much at their API rates (to confirm in the pilot). */
const KIRI_USD_PER_JOB = 1;
export const MAX_SPLATS = 300_000;

export function serviceKeySet(s: Model3dService): boolean {
  return s === "kiri" ? !!process.env.KIRI_API_KEY : !!process.env.REPLICATE_API_TOKEN;
}

async function call(url: string, init: RequestInit, where: string, ms = 50_000): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    throw new ServiceError("busy", `${where}: ${(e as Error).name}`);
  }
  if (r.status === 401 || r.status === 403 || r.status === 402) throw new ServiceError("config", `${where} ${r.status}`);
  if (r.status === 400 || r.status === 413 || r.status === 422) throw new ServiceError("input", `${where} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  if (!r.ok) throw new ServiceError("busy", `${where} ${r.status}`);
  return r;
}

// ------------------------------------------------------------------ Replicate vid2scene

const rBase = () => process.env.REPLICATE_BASE_URL || "https://api.replicate.com";
const rAuth = () => {
  const t = process.env.REPLICATE_API_TOKEN;
  if (!t) throw new ServiceError("config", "REPLICATE_API_TOKEN not set");
  return { authorization: `Bearer ${t}` };
};

async function vid2sceneVersion(): Promise<string> {
  if (process.env.VID2SCENE_VERSION) return process.env.VID2SCENE_VERSION;
  const r = await call(`${rBase()}/v1/models/kfarr/vid2scene`, { headers: rAuth() }, "replicate model");
  const m = (await r.json()) as { latest_version?: { id?: string } };
  if (!m.latest_version?.id) throw new ServiceError("busy", "vid2scene: no version");
  return m.latest_version.id;
}

async function vid2sceneStart(videoUrl: string): Promise<string> {
  const version = await vid2sceneVersion();
  const r = await call(
    `${rBase()}/v1/predictions`,
    { method: "POST", headers: { ...rAuth(), "content-type": "application/json" }, body: JSON.stringify({ version, input: { video: videoUrl, training_max_num_gaussians: MAX_SPLATS } }) },
    "replicate",
  );
  const p = (await r.json()) as { id?: string };
  if (!p.id) throw new ServiceError("busy", "replicate: no prediction id");
  return p.id;
}

async function vid2sceneStatus(id: string): Promise<JobState & { costUsd?: number }> {
  const r = await call(`${rBase()}/v1/predictions/${encodeURIComponent(id)}`, { headers: rAuth() }, "replicate");
  const p = (await r.json()) as { status?: string; output?: unknown; error?: unknown; metrics?: { predict_time?: number } };
  const seconds = p.metrics?.predict_time;
  const costUsd = seconds ? Math.round(seconds * REPLICATE_USD_PER_S * 10000) / 10000 : undefined;
  if (p.status === "succeeded") {
    const url = firstUrl(p.output);
    return url ? { status: "ok", plyUrl: url, seconds, costUsd } : { status: "failed", error: "no output file" };
  }
  if (p.status === "failed" || p.status === "canceled") return { status: "failed", error: String(p.error ?? p.status).slice(0, 300), costUsd };
  return { status: "running" };
}

// ------------------------------------------------------------------ KIRI Engine

const kBase = () => process.env.KIRI_API_BASE || "https://api.kiriengine.app";
const kAuth = () => {
  const k = process.env.KIRI_API_KEY;
  if (!k) throw new ServiceError("config", "KIRI_API_KEY not set");
  return { authorization: `Bearer ${k}` };
};
type KiriReply<T> = { code?: number; ok?: boolean; msg?: string; data?: T };

async function kiriStart(video: Blob): Promise<string> {
  const form = new FormData();
  form.set("videoFile", video, "turntable.mp4");
  form.set("isMesh", "0");
  form.set("isMask", "1"); // KIRI's own object masking: the turntable's still background is removed
  const r = await call(`${kBase()}/api/v1/open/3dgs/video`, { method: "POST", headers: kAuth(), body: form }, "kiri", 55_000);
  const j = (await r.json()) as KiriReply<{ serialize?: string }>;
  if (!j.data?.serialize) throw new ServiceError("input", `kiri: ${j.msg ?? "no task id"}`);
  return j.data.serialize;
}

async function kiriStatus(id: string): Promise<JobState & { costUsd?: number }> {
  const r = await call(`${kBase()}/api/v1/open/model/getStatus?serialize=${encodeURIComponent(id)}`, { headers: kAuth() }, "kiri");
  const j = (await r.json()) as KiriReply<{ status?: number }>;
  // KIRI: -1 uploading, 0 processing, 1 failed, 2 done, 3 queued, 4 expired.
  const s = j.data?.status;
  if (s === 2) {
    const z = await call(`${kBase()}/api/v1/open/model/getModelZip?serialize=${encodeURIComponent(id)}`, { headers: kAuth() }, "kiri");
    const zj = (await z.json()) as KiriReply<{ modelUrl?: string }>;
    return zj.data?.modelUrl ? { status: "ok", zipUrl: zj.data.modelUrl, costUsd: KIRI_USD_PER_JOB } : { status: "failed", error: "no download link" };
  }
  if (s === 1 || s === 4) return { status: "failed", error: s === 1 ? "KIRI could not build this one" : "expired", costUsd: KIRI_USD_PER_JOB };
  return { status: "running" };
}

/** The first .ply inside a zip (KIRI's download). Reads the zip's central directory. */
export function plyFromZip(zip: Uint8Array): Uint8Array {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ServiceError("input", "not a zip");
  const entries = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  for (let e = 0; e < entries; e++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen));
    if (/\.ply$/i.test(name)) {
      const dataAt = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const raw = zip.subarray(dataAt, dataAt + size);
      if (method === 0) return raw;
      if (method === 8) return new Uint8Array(inflateRawSync(raw));
      throw new ServiceError("input", `zip method ${method}`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new ServiceError("input", "no .ply in the zip");
}

// ------------------------------------------------------------------ either

export async function startJob(service: Model3dService, video: { url: string; blob: () => Promise<Blob> }): Promise<string> {
  return service === "kiri" ? kiriStart(await video.blob()) : vid2sceneStart(video.url);
}

export async function jobStatus(service: Model3dService, id: string) {
  return service === "kiri" ? kiriStatus(id) : vid2sceneStatus(id);
}

/** Downloads the finished .ply (unzipping KIRI's download). */
export async function fetchPly(state: { plyUrl?: string; zipUrl?: string }): Promise<Uint8Array> {
  const url = state.plyUrl ?? state.zipUrl;
  if (!url) throw new ServiceError("input", "no file");
  const r = await call(url, {}, "download", 55_000);
  const bytes = new Uint8Array(await r.arrayBuffer());
  return state.zipUrl ? plyFromZip(bytes) : bytes;
}

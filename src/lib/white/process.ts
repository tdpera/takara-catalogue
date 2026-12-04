import "server-only";
/**
 * Works through a shop's white-background queue (see the detail_media migration). Runs as the
 * signed-in staff member whose app called /api/media/white, so storage and database access are
 * theirs and stay inside their shop.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PieceBox } from "@/lib/ai/shared";
import { checkBox } from "@/lib/ai/validate";
import { frameName, whiteHdDir, whitePhotoPaths, whiteTag } from "@/lib/media-paths";
import type { WhiteProvider } from "./config";
import { cropFor, serviceInput, whiteVersion } from "./composite";
import { COST_PER_IMAGE, matte, WhiteError } from "./providers";
import sharp from "sharp";

/** Frames per call for an HD 360°, and how many at once. */
const HD_BATCH = 8;
const HD_PARALLEL = 4;

type Job = {
  id: string; piece_id: string; type: "photo" | "spin_hd"; part: string; path: string; thumb: string | null;
  frames: number | null; cell: number | null; done: number; clean_path: string | null;
};

async function getFile(supabase: SupabaseClient, path: string): Promise<Buffer> {
  const { data, error } = await supabase.storage.from("media").download(path);
  if (error || !data) throw new WhiteError("busy", `download ${path}: ${error?.message ?? "missing"}`);
  return Buffer.from(await data.arrayBuffer());
}

async function putFile(supabase: SupabaseClient, path: string, body: Buffer) {
  const { error } = await supabase.storage.from("media").upload(path, body, { contentType: "image/jpeg", upsert: false });
  if (error && !/exists|duplicate/i.test(error.message)) throw new WhiteError("busy", `upload ${path}: ${error.message}`);
}

/** The box AI fill found around the piece in its main photo, if any. */
async function pieceBox(supabase: SupabaseClient, pieceId: string): Promise<PieceBox | null> {
  const { data } = await supabase
    .from("ai_requests")
    .select("result")
    .eq("piece_id", pieceId)
    .eq("kind", "fill")
    .eq("status", "ok")
    .order("finished_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ result: { box?: PieceBox | null } | null }>();
  return checkBox(data?.result?.box ?? null);
}

/** One photo on white. Returns the files written. */
export async function whitenPhoto(provider: WhiteProvider, original: Buffer, box: PieceBox | null) {
  const meta = await sharp(original).metadata();
  const crop = cropFor(box, meta.width ?? 0, meta.height ?? 0);
  const mask = await matte(provider, await serviceInput(original, crop));
  return whiteVersion(original, mask, crop, true);
}

export type StepResult = "none" | "done" | "stopped";

/**
 * Takes the next job in the shop and does it (a photo, or up to 8 frames of an HD 360°).
 * "stopped": the service refused the key, so the caller should stop for now.
 */
export async function processNext(supabase: SupabaseClient, shopId: string, provider: WhiteProvider): Promise<StepResult> {
  const { data: job, error } = await supabase.rpc("claim_clean", { p_shop: shopId });
  if (error) throw error;
  if (!job) return "none";
  const j = job as Job;

  const claim = await supabase.rpc("claim_ai_request", { p_shop: shopId, p_piece: j.piece_id, p_kind: "white" });
  if (claim.error) {
    // Over today's limit: leave it in the queue for tomorrow (it's taken again after 3 minutes).
    if (claim.error.message === "ai_rate_shop") return "stopped";
    throw claim.error;
  }
  const started = Date.now();
  let images = 0;
  const finish = (status: string, detail?: string) =>
    supabase.rpc("finish_ai_request", {
      p_id: claim.data as string, p_status: status, p_model: provider, p_input_tokens: null, p_output_tokens: null,
      p_duration_ms: Date.now() - started, p_result: status === "ok" ? { media: j.id, images } : null,
      p_cost_usd: images * COST_PER_IMAGE[provider] || null,
    }).then(({ error: e }) => e && console.error("[white] finish:", e.message, detail ?? ""));

  try {
    if (j.type === "photo") {
      const original = await getFile(supabase, j.path);
      const box = j.part === "main" ? await pieceBox(supabase, j.piece_id) : null;
      images = 1;
      const out = await whitenPhoto(provider, original, box);
      const paths = whitePhotoPaths(j.path, whiteTag());
      await putFile(supabase, paths.main, out.full);
      await putFile(supabase, paths.thumb, out.thumb);
      const saved = await supabase.rpc("save_clean", { p_media: j.id, p_status: "ok", p_path: paths.main, p_thumb: paths.thumb, p_frames: null, p_provider: provider });
      if (saved.error) throw saved.error;
    } else {
      const total = j.frames ?? 0;
      const dir = j.done > 0 && j.clean_path ? j.clean_path : whiteHdDir(j.path, whiteTag());
      const todo = Array.from({ length: Math.max(0, Math.min(HD_BATCH, total - j.done)) }, (_, k) => j.done + k);
      for (let i = 0; i < todo.length; i += HD_PARALLEL) {
        await Promise.all(
          todo.slice(i, i + HD_PARALLEL).map(async (f) => {
            const original = await getFile(supabase, j.path + frameName(f));
            const mask = await matte(provider, await serviceInput(original, null));
            images++;
            const out = await whiteVersion(original, mask, null, false);
            await putFile(supabase, dir + frameName(f), out.full);
          }),
        );
      }
      const saved = await supabase.rpc("save_clean", { p_media: j.id, p_status: "ok", p_path: dir, p_thumb: null, p_frames: j.done + todo.length, p_provider: provider });
      if (saved.error) throw saved.error;
    }
    await finish("ok");
    return "done";
  } catch (e) {
    const kind = e instanceof WhiteError ? e.kind : "busy";
    const detail = e instanceof Error ? e.message : String(e);
    console.error(`[white] ${j.type} ${j.id}: ${kind}: ${detail}`);
    if (kind === "image") {
      await supabase.rpc("save_clean", { p_media: j.id, p_status: "failed", p_path: null, p_thumb: null, p_frames: null, p_provider: provider });
      await finish("error", detail);
      return "done";
    }
    // Busy or refused: the job stays 'working' and is taken again after 3 minutes.
    await finish(kind === "config" ? "error" : "busy", detail);
    if (kind === "config") return "stopped";
    throw e;
  }
}

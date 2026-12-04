/**
 * POST /api/model3d  — the 3D model pilot (shop owners and managers of pilot shops).
 *   { action: "start", pieceId }  sends the piece's stored turntable video to the chosen service
 *                                 and records the job as a model_3d media row.
 *   { action: "check", mediaId }  asks the service how the job is going; when it's done, converts
 *                                 the result for phones (lib/model3d/splat.ts) and stores it.
 * Jobs take minutes, so there is no webhook: the piece page checks while it's open.
 * 200 { status: "running" | "ok" | "failed", mediaId? }  ·  4xx/5xx { error }
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { modelPath } from "@/lib/media-paths";
import { plyToSplat, SplatError } from "@/lib/model3d/splat";
import { fetchPly, jobStatus, MAX_SPLATS, ServiceError, serviceKeySet, startJob, type Model3dService } from "@/lib/model3d/services";
import type { ModelJob } from "@/lib/catalogue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A job still running after this long is treated as lost. */
const GIVE_UP_MS = 3 * 60 * 60 * 1000;

const Req = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), pieceId: z.uuid() }),
  z.object({ action: z.literal("check"), mediaId: z.uuid() }),
]);

type Job = ModelJob & { id?: string; request?: string; splats?: number };
const json = (body: object, status = 200) => NextResponse.json(body, { status });

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return json({ error: "forbidden" }, 403);
  const body = Req.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "bad_request" }, 400);
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return json({ error: "auth" }, 401);
  const user = auth.user;

  // ------------------------------------------------------------ start
  if (body.data.action === "start") {
    const pieceId = body.data.pieceId;
    const { data: piece } = await supabase.from("pieces").select("shop_id").eq("id", pieceId).maybeSingle<{ shop_id: string }>();
    if (!piece) return json({ error: "not_found" }, 404);
    const { data: media } = await supabase
      .from("piece_media")
      .select("id, type, storage_path, job")
      .eq("piece_id", pieceId)
      .in("type", ["spin_video", "model_3d"])
      .order("created_at", { ascending: false });
    const rows = (media ?? []) as { id: string; type: string; storage_path: string; job: Job | null }[];
    const running = rows.find((m) => m.type === "model_3d" && m.job?.status === "running");
    if (running) return json({ status: "running", mediaId: running.id });
    const video = rows.find((m) => m.type === "spin_video");
    if (!video) return json({ error: "no_video" }, 409);

    const { data: settings } = await supabase.from("takara_settings").select("model3d_service").maybeSingle<{ model3d_service: Model3dService }>();
    const service = settings?.model3d_service ?? "vid2scene";
    if (!serviceKeySet(service)) return json({ error: "not_configured" }, 503);

    const claim = await supabase.rpc("claim_ai_request", { p_shop: piece.shop_id, p_piece: pieceId, p_kind: "model3d" });
    if (claim.error) {
      if (claim.error.message === "ai_rate_shop") return json({ error: "limit" }, 429);
      if (claim.error.code === "42501") return json({ error: "forbidden" }, 403);
      return json({ error: "busy" }, 503);
    }
    const request = claim.data as string;
    const started = Date.now();
    const fail = (status: string, detail: string) =>
      supabase.rpc("finish_ai_request", {
        p_id: request, p_status: status, p_model: service, p_input_tokens: null, p_output_tokens: null,
        p_duration_ms: Date.now() - started, p_result: null, p_cost_usd: null,
      }).then(({ error }) => error && console.error("[3d] finish:", error.message, detail));

    let jobId: string;
    try {
      const signed = await supabase.storage.from("media").createSignedUrl(video.storage_path, 2 * 60 * 60);
      if (signed.error || !signed.data) throw new ServiceError("busy", `sign: ${signed.error?.message}`);
      jobId = await startJob(service, {
        url: signed.data.signedUrl,
        blob: async () => {
          const d = await supabase.storage.from("media").download(video.storage_path);
          if (d.error || !d.data) throw new ServiceError("busy", `download: ${d.error?.message}`);
          return d.data;
        },
      });
    } catch (e) {
      const kind = e instanceof ServiceError ? e.kind : "busy";
      console.error("[3d] start:", e instanceof Error ? e.message : e);
      await fail(kind === "busy" ? "busy" : "error", String(e));
      return json({ error: kind === "config" ? "not_configured" : kind === "input" ? "video" : "busy" }, kind === "input" ? 422 : 503);
    }

    const mediaId = randomUUID();
    const job: Job = { status: "running", service, id: jobId, request, started_at: new Date().toISOString() };
    const ins = await supabase.from("piece_media").insert({
      id: mediaId, piece_id: pieceId, shop_id: piece.shop_id, type: "model_3d",
      storage_path: modelPath(piece.shop_id, pieceId, mediaId), sort_order: 4, job, created_by: user.id,
    });
    if (ins.error) {
      console.error("[3d] record:", ins.error.message);
      await fail("error", ins.error.message);
      return json({ error: "busy" }, 503);
    }
    return json({ status: "running", mediaId });
  }

  // ------------------------------------------------------------ check
  const mediaId = body.data.mediaId;
  const { data: m } = await supabase
    .from("piece_media")
    .select("id, shop_id, type, storage_path, job")
    .eq("id", mediaId)
    .maybeSingle<{ id: string; shop_id: string; type: string; storage_path: string; job: Job | null }>();
  if (!m || m.type !== "model_3d" || !m.job) return json({ error: "not_found" }, 404);
  const job = m.job;
  if (job.status !== "running" || !job.id || !job.service) return json({ status: job.status, mediaId });

  const save = async (next: Job, bytes?: number) => {
    const r = await supabase.rpc("save_model_job", { p_media: mediaId, p_job: next, p_bytes: bytes ?? null });
    if (r.error) throw r.error;
    if (job.request) {
      const f = await supabase.rpc("finish_ai_request", {
        p_id: job.request, p_status: next.status === "ok" ? "ok" : "error", p_model: job.service,
        p_input_tokens: null, p_output_tokens: null,
        p_duration_ms: job.started_at ? Date.now() - Date.parse(job.started_at) : null,
        p_result: next.status === "ok" ? { media: mediaId, splats: next.splats ?? null } : null,
        p_cost_usd: next.cost_usd ?? null,
      });
      if (f.error) console.error("[3d] finish:", f.error.message);
    }
  };
  const done = (extra: Partial<Job>): Job => ({ ...job, ...extra, finished_at: new Date().toISOString() });

  try {
    const state = await jobStatus(job.service as Model3dService, job.id);
    if (state.status === "running") {
      if (job.started_at && Date.now() - Date.parse(job.started_at) > GIVE_UP_MS) {
        await save(done({ status: "failed", error: "timed out" }));
        return json({ status: "failed", mediaId });
      }
      return json({ status: "running", mediaId });
    }
    if (state.status === "failed") {
      await save(done({ status: "failed", error: state.error, cost_usd: state.costUsd }));
      return json({ status: "failed", mediaId });
    }
    const ply = await fetchPly(state);
    const out = plyToSplat(ply, MAX_SPLATS);
    const up = await supabase.storage.from("media").upload(m.storage_path, out.splat, { contentType: "application/octet-stream", upsert: true });
    if (up.error) throw new ServiceError("busy", `upload: ${up.error.message}`);
    await save(done({ status: "ok", seconds: state.seconds, cost_usd: state.costUsd, splats: out.count }), out.splat.byteLength);
    return json({ status: "ok", mediaId });
  } catch (e) {
    console.error("[3d] check:", e instanceof Error ? e.message : e);
    if (e instanceof SplatError || (e instanceof ServiceError && e.kind === "input")) {
      await save(done({ status: "failed", error: e.message.slice(0, 200) })).catch(() => {});
      return json({ status: "failed", mediaId });
    }
    if (e && typeof e === "object" && "code" in e && (e as { code?: string }).code === "42501") return json({ error: "forbidden" }, 403);
    return json({ error: "busy" }, 503);
  }
}

/**
 * POST /api/ai/closeup: does a close-up show what it should (the clasp, the back, a hallmark,
 * the stones), sharply? Advice for the salesperson only: the photo is kept whatever the answer.
 *
 * multipart/form-data: shopId, pieceId (the piece's id, saved or not yet), part, image.
 * 200 { ok: true, showsPart, sharp }
 * 4xx/5xx { ok: false, error, retryAfterS? } (same codes as /api/ai/fill)
 *
 * The photo is only read, never stored here (the upload queue stores it).
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { aiConfigured, checkCloseUp } from "@/lib/ai/claude";
import { CLOSEUP_PARTS } from "@/lib/ai/shared";
import { sniffImage } from "@/lib/image-sniff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 4_500_000;
const Fields = z.object({ shopId: z.uuid(), pieceId: z.uuid(), part: z.enum(CLOSEUP_PARTS) });

function fail(status: number, error: string, retryAfterS?: number) {
  const headers = retryAfterS ? { "retry-after": String(retryAfterS) } : undefined;
  return NextResponse.json({ ok: false, error, ...(retryAfterS ? { retryAfterS } : {}) }, { status, headers });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return fail(403, "forbidden");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 10_000) return fail(413, "too_large");

  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail(401, "auth");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "bad_request");
  }
  const fields = Fields.safeParse({ shopId: form.get("shopId"), pieceId: form.get("pieceId"), part: form.get("part") });
  const image = form.get("image");
  if (!fields.success || !(image instanceof Blob) || image.size === 0) return fail(400, "bad_request");
  if (image.size > MAX_BYTES) return fail(413, "too_large");
  const bytes = new Uint8Array(await image.arrayBuffer());
  const mediaType = sniffImage(bytes);
  if (!mediaType) return fail(400, "bad_request");
  if (!aiConfigured()) return fail(503, "not_configured");

  const claim = await supabase.rpc("claim_ai_request", { p_shop: fields.data.shopId, p_piece: fields.data.pieceId, p_kind: "closeup" });
  if (claim.error) {
    if (claim.error.message === "ai_rate_user") return fail(429, "rate_limited", Number(claim.error.hint) || 60);
    if (claim.error.message === "ai_rate_shop") return fail(429, "quota");
    if (claim.error.code === "42501") return fail(403, "forbidden");
    return fail(503, "busy", 10);
  }

  const started = Date.now();
  const run = await checkCloseUp({ base64: Buffer.from(bytes).toString("base64"), mediaType }, fields.data.part);
  const finish = await supabase.rpc("finish_ai_request", {
    p_id: claim.data as string,
    p_status: run.ok ? "ok" : run.error === "not_configured" ? "error" : run.error,
    p_model: run.model ?? null,
    p_input_tokens: run.inputTokens ?? null,
    p_output_tokens: run.outputTokens ?? null,
    p_duration_ms: Date.now() - started,
    p_result: run.ok ? { part: fields.data.part, shows_part: run.showsPart, sharp: run.sharp } : null,
  });
  if (finish.error) console.error("[ai-closeup] finish failed:", finish.error.message);

  if (run.ok) return NextResponse.json({ ok: true, showsPart: run.showsPart, sharp: run.sharp });
  switch (run.error) {
    case "busy":
      return fail(503, "busy", run.retryAfterS);
    case "timeout":
      return fail(504, "timeout");
    case "not_configured":
      return fail(503, "not_configured");
    case "refused":
      return fail(422, "refused");
    default:
      return fail(502, "error");
  }
}

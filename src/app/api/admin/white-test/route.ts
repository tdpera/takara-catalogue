/**
 * POST /api/admin/white-test  multipart { image, provider }  — Takara admins only.
 * One test photo through one matte service, for /admin/white-test: the white version customers
 * would see, and the same cut-out on dark grey to check edges. Nothing is stored: the results go
 * back to the page and are gone when it closes.
 * 200 { ok: true, white, dark (data URLs), ms, costUsd }  ·  { ok: false, error }
 */
import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { supabaseServer } from "@/lib/supabase/server";
import { providerKeySet, WHITE_PROVIDERS, type WhiteProvider } from "@/lib/white/config";
import { darkPreview, serviceInput, whiteVersion } from "@/lib/white/composite";
import { COST_PER_IMAGE, matte, WhiteError } from "@/lib/white/providers";
import { sniffImage } from "@/lib/image-sniff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 12 * 1024 * 1024;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const dataUrl = (b: Buffer) => `data:image/jpeg;base64,${b.toString("base64")}`;

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return fail("forbidden", 403);
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("auth", 401);
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (isAdmin !== true) return fail("forbidden", 403);

  const form = await req.formData().catch(() => null);
  const provider = form?.get("provider");
  const file = form?.get("image");
  if (typeof provider !== "string" || !(WHITE_PROVIDERS as string[]).includes(provider)) return fail("bad_request");
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_BYTES) return fail("bad_image");
  if (!providerKeySet(provider as WhiteProvider)) return fail("no_key", 503);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(new Uint8Array(bytes))) return fail("bad_image");

  const started = Date.now();
  try {
    // As the phone stores photos: at most 1600 px.
    const original = await sharp(bytes).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const mask = await matte(provider as WhiteProvider, await serviceInput(original, null));
    const [white, dark] = await Promise.all([whiteVersion(original, mask, null, true), darkPreview(original, mask)]);
    return NextResponse.json(
      { ok: true, white: dataUrl(white.full), dark: dataUrl(dark), ms: Date.now() - started, costUsd: COST_PER_IMAGE[provider as WhiteProvider] },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    const kind = e instanceof WhiteError ? e.kind : "busy";
    console.error(`[white-test] ${provider}:`, e instanceof Error ? e.message : e);
    return fail(kind === "config" ? "refused" : kind === "image" ? "bad_image" : "busy", kind === "image" ? 422 : 503);
  }
}

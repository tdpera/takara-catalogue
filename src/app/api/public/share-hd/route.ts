/**
 * POST /api/public/share-hd  { token, pieceId }
 * The sharper 360° of one piece on a Digital tray: signed links to its 72 frames (on white when
 * ready). Asked for only when the customer opens that piece, so a tray of 24 pieces doesn't sign
 * 1,700 links up front. Same checks as the tray page: a live link, a piece on that tray.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { mediaSigner, siteDb } from "@/lib/supabase/admin";
import { isBot } from "@/lib/visitors";
import { hdFrames } from "@/lib/media-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{22}$/), pieceId: z.uuid() });
type Share = { status: string; pieces: { id: string; hd: { dir: string; frames: number } | null }[] };

const fail = (status = 400) => NextResponse.json({ ok: false }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host")) return fail(403);
  if (isBot(req.headers.get("user-agent"))) return fail(403);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail();
  const share = await siteDb().rpc<Share>("get_share", { p_token: parsed.data.token });
  if (!share || share.status !== "ok") return fail(404);
  const hd = share.pieces.find((p) => p.id === parsed.data.pieceId)?.hd;
  if (!hd?.frames) return fail(404);
  const paths = hdFrames(hd.dir, hd.frames);
  const urls = await mediaSigner().sign(paths, 24 * 3600);
  if (!paths.every((p) => urls.has(p))) return fail(503);
  return NextResponse.json({ ok: true, urls: paths.map((p) => urls.get(p)!) }, { headers: { "cache-control": "no-store" } });
}

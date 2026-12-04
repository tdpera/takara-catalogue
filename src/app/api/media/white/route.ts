/**
 * POST /api/media/white  { shopId }
 * Works through the shop's white-background queue for up to ~40 seconds, as the signed-in
 * staff member (their storage and database access, inside their shop). The app calls it again
 * while jobs remain (lib/white/worker.ts).
 * 200 { configured: boolean, remaining: number, processed: number }
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { whiteProvider } from "@/lib/white/config";
import { processNext } from "@/lib/white/process";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BUDGET_MS = 40_000;

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = z.object({ shopId: z.uuid() }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "auth" }, { status: 401 });
  const shopId = body.data.shopId;

  const provider = await whiteProvider(supabase);
  if (!provider) return NextResponse.json({ configured: false, remaining: 0, processed: 0 });

  const started = Date.now();
  let processed = 0;
  let stopped = false;
  try {
    while (Date.now() - started < BUDGET_MS) {
      const r = await processNext(supabase, shopId, provider);
      if (r === "none") break;
      if (r === "stopped") {
        stopped = true;
        break;
      }
      processed++;
    }
  } catch (e) {
    console.error("[white] stopped:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "busy" }, { status: 503 });
  }
  const { data: remaining } = await supabase.rpc("clean_pending", { p_shop: shopId });
  return NextResponse.json({ configured: !stopped, remaining: Number(remaining ?? 0), processed });
}

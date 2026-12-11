"use server";
/**
 * "Load the demo shop", for the demo account only: builds (or rebuilds) the demo shop with its
 * pictures, rates, website, sent tray and customer trays, and opens it. Runs on the server with
 * the service role (lib/supabase/admin.ts), because it writes pictures and demo history that the
 * app's own screens don't create. Takes about 10-20 seconds. A rebuild keeps the name given for a
 * pitch (renameDemo), so the shop can carry a retailer's own name.
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireShop, requireUser, SHOP_COOKIE } from "@/lib/session";
import { isDemoPhone } from "@/lib/demo";
import { demoDb } from "@/lib/supabase/admin";
import { demoNameFor, loadDemoShop } from "../../scripts/demo-shop.mjs";
import type { MessageKey } from "@/i18n";

export async function loadDemo(): Promise<{ ok: true } | { error: MessageKey }> {
  const { user } = await requireUser();
  if (!isDemoPhone(user.phone)) return { error: "common.notAllowed" };
  try {
    const db = demoDb();
    // Keep a pitch name; an old default name ("Al Noor Jewellers (demo)") becomes "Demo Store".
    const { data: old } = await db.from("shops").select("name").eq("is_demo", true).eq("created_by", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle<{ name: string }>();
    const r = await loadDemoShop(db, { ownerId: user.id, ownerPhone: "+" + (user.phone ?? "").replace(/\D/g, ""), name: demoNameFor(old?.name) });
    (await cookies()).set(SHOP_COOKIE, r.shopId, { maxAge: 31536000, sameSite: "lax", path: "/", httpOnly: true });
  } catch (e) {
    console.error("[demo]", e instanceof Error ? e.message : e);
    return { error: "demo.failed" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Renames the demo shop before a pitch (demo account, demo shop only). */
export async function renameDemo(_prev: { ok?: true; error?: MessageKey } | null, form: FormData): Promise<{ ok?: true; error?: MessageKey }> {
  const { supabase, user, current } = await requireShop();
  if (!isDemoPhone(user.phone) || !current.shop.is_demo || current.role !== "owner") return { error: "common.notAllowed" };
  const name = String(form.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 60) return { error: "demo.pitchNameError" };
  const { error } = await supabase.from("shops").update({ name }).eq("id", current.shop_id);
  if (error) {
    console.error("[demo] rename", error.message);
    return { error: "demo.failed" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import type { SendResult } from "@/app/contact/actions";

const input = z.object({ shop: z.uuid(), body: z.string().trim().min(1).max(2000) });

/** A Takara admin answers a shop. The database checks the caller is a Takara admin. */
export async function sendTakaraReply(raw: { shop: string; body: string }): Promise<SendResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: typeof raw.body === "string" && raw.body.trim() === "" ? "contact.errorEmpty" : "common.error" };
  }
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("takara_reply", { p_shop: parsed.data.shop, p_body: parsed.data.body });
  if (error) return { ok: false, error: error.code === "42501" ? "common.notAllowed" : error.code === "22023" ? "contact.errorEmpty" : "common.error" };
  revalidatePath(`/admin/messages/${parsed.data.shop}`);
  revalidatePath("/admin/messages");
  revalidatePath("/admin");
  return { ok: true };
}

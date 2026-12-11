"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import type { MessageKey } from "@/i18n";
import { TOPICS } from "@/components/contact/topics";

export type SendResult = { ok: true } | { ok: false; error: MessageKey };

const input = z.object({
  shop: z.uuid(),
  topic: z.enum(TOPICS).nullable(),
  body: z.string().trim().min(1).max(2000),
});

/** Maps the database's refusal of a message to words. */
function sendError(err: { code?: string; message?: string }): MessageKey {
  if (/support_rate/.test(err.message ?? "")) return "contact.errorRate";
  if (err.code === "42501") return "common.notAllowed";
  if (err.code === "22023") return "contact.errorEmpty";
  return "common.error";
}

/**
 * Shop staff write to Takara (any shop they're in, open, waiting for approval or suspended: the
 * database checks). At most 30 messages an hour per shop.
 */
export async function sendSupportMessage(raw: { shop: string; topic: string | null; body: string }): Promise<SendResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: typeof raw.body === "string" && raw.body.trim() === "" ? "contact.errorEmpty" : "common.error" };
  }
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("send_support_message", {
    p_shop: parsed.data.shop,
    p_topic: parsed.data.topic,
    p_body: parsed.data.body,
  });
  if (error) return { ok: false, error: sendError(error) };
  revalidatePath("/contact");
  return { ok: true };
}

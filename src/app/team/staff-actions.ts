"use server";
/**
 * Who looks after what (owners and managers only: the database functions check, and the pages
 * hide the controls from salespeople).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireShop } from "@/lib/session";
import { CATEGORIES } from "@/lib/ai/shared";
import type { MessageKey } from "@/i18n";

export type StaffResult = { ok: true } | { ok: false; error: MessageKey };

const errorKey = (code: string | undefined): MessageKey =>
  code === "42501" ? "common.notAllowed" : code === "22023" ? "staff.notMember" : "staff.saveFailed";

/** This person looks after the category (userId), or nobody does (null). */
export async function setSectionStaff(category: string, userId: string | null): Promise<StaffResult> {
  if (!(CATEGORIES as readonly string[]).includes(category) || (userId !== null && !z.uuid().safeParse(userId).success)) return { ok: false, error: "common.error" };
  const { supabase, current } = await requireShop();
  const { error } = await supabase.rpc("set_section_staff", { p_shop: current.shop_id, p_category: category, p_user: userId });
  if (error) return { ok: false, error: errorKey(error.code) };
  revalidatePath("/team", "layout");
  revalidatePath("/trays", "layout");
  return { ok: true };
}

/** This person looks after the piece (userId), or its section's person does again (null). */
export async function setPieceResponsible(pieceId: string, userId: string | null): Promise<StaffResult> {
  if (!z.uuid().safeParse(pieceId).success || (userId !== null && !z.uuid().safeParse(userId).success)) return { ok: false, error: "common.error" };
  const { supabase } = await requireShop();
  const { error } = await supabase.rpc("set_piece_responsible", { p_piece: pieceId, p_user: userId });
  if (error) return { ok: false, error: errorKey(error.code) };
  revalidatePath(`/p/${pieceId}`);
  revalidatePath("/team", "layout");
  revalidatePath("/trays", "layout");
  return { ok: true };
}

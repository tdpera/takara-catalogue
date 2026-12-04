"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/session";

const input = z.object({ shop: z.uuid(), status: z.enum(["active", "suspended"]) });

/**
 * Approve or decline a new shop, suspend or reactivate one. The database checks that the caller
 * is a Takara admin and logs the change; nothing is sent to the shop (contact them on WhatsApp).
 */
export async function setShopStatus(form: FormData): Promise<void> {
  const parsed = input.safeParse({ shop: form.get("shop"), status: form.get("status") });
  if (!parsed.success) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("admin_set_shop_status", { p_shop: parsed.data.shop, p_status: parsed.data.status });
  if (error) throw error;
  revalidatePath("/admin");
  revalidatePath(`/admin/shops/${parsed.data.shop}`);
}

const pilotInput = z.object({ shop: z.uuid(), on: z.enum(["1", "0"]) });

/** The 3D model pilot, per shop: owners and managers there get "Make 3D model". */
export async function setModel3dPilot(form: FormData): Promise<void> {
  const parsed = pilotInput.safeParse({ shop: form.get("shop"), on: form.get("on") });
  if (!parsed.success) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("admin_set_model3d_pilot", { p_shop: parsed.data.shop, p_on: parsed.data.on === "1" });
  if (error) throw error;
  revalidatePath(`/admin/shops/${parsed.data.shop}`);
}

const settingsInput = z.object({
  white: z.enum(["birefnet", "photoroom", "none"]).optional(),
  model3d: z.enum(["vid2scene", "kiri"]).optional(),
});

/** The white-background service in use (or none), and the 3D pilot's service. Takara-wide. */
export async function setServices(form: FormData): Promise<void> {
  const parsed = settingsInput.safeParse({ white: form.get("white") ?? undefined, model3d: form.get("model3d") ?? undefined });
  if (!parsed.success) return;
  const { supabase } = await requireUser();
  const { data: cur } = await supabase.from("takara_settings").select("white_provider, model3d_service").maybeSingle<{ white_provider: string | null; model3d_service: string }>();
  const white = parsed.data.white === undefined ? (cur?.white_provider ?? null) : parsed.data.white === "none" ? null : parsed.data.white;
  const { error } = await supabase.rpc("admin_set_settings", { p_white_provider: white, p_model3d_service: parsed.data.model3d ?? cur?.model3d_service ?? null });
  if (error) throw error;
  revalidatePath("/admin/white-test");
}

import "server-only";
/**
 * Which service makes white backgrounds, if any. Takara picks it on /admin/white-test (stored in
 * takara_settings); its key must also be in the server environment. Keys never leave the server.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type WhiteProvider = "birefnet" | "photoroom";
export const WHITE_PROVIDERS: WhiteProvider[] = ["birefnet", "photoroom"];

/** Is this provider's key set on the server? */
export function providerKeySet(p: WhiteProvider): boolean {
  return p === "birefnet" ? !!process.env.REPLICATE_API_TOKEN : !!process.env.PHOTOROOM_API_KEY;
}

/** The provider in use: chosen by Takara and with its key set; otherwise null (photos stay as taken). */
export async function whiteProvider(supabase: SupabaseClient): Promise<WhiteProvider | null> {
  const { data } = await supabase.from("takara_settings").select("white_provider").maybeSingle<{ white_provider: WhiteProvider | null }>();
  const p = data?.white_provider ?? null;
  return p && providerKeySet(p) ? p : null;
}

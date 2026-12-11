import "server-only";
/**
 * What a client did with the trays you sent them: how many times they opened each link, and which
 * pieces they chose (their enquiries). Clients, shares and link opens are private to the
 * salesperson who added the client (RLS); the choices come from site_trays, linked by share_id.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type ClientTray = {
  id: string; token: string; createdAt: string; expiresAt: string; revoked: boolean;
  pieceIds: string[]; views: string[]; // open times, oldest first
};
export type ClientChoice = { id: string; code: string; createdAt: string; openedAt: string | null; pieceIds: string[]; channel: "whatsapp" | "in_store" };
export type ClientActivity = { trays: ClientTray[]; choices: ClientChoice[]; views: number; lastView: string | null; waiting: number };

const EMPTY: ClientActivity = { trays: [], choices: [], views: 0, lastView: null, waiting: 0 };

type ShareRow = {
  id: string; client_id: string; public_token: string; piece_ids: string[]; created_at: string; expires_at: string;
  revoked_at: string | null; share_views: { viewed_at: string }[];
};
type ChoiceRow = { id: string; share_id: string; code: string; created_at: string; opened_at: string | null; piece_ids: string[]; channel: "whatsapp" | "in_store" };

export async function loadClientActivity(supabase: SupabaseClient, shopId: string, clientIds?: string[]): Promise<Map<string, ClientActivity>> {
  let q = supabase
    .from("shares")
    .select("id, client_id, public_token, piece_ids, created_at, expires_at, revoked_at, share_views(viewed_at)")
    .eq("shop_id", shopId)
    .not("client_id", "is", null)
    .order("created_at", { ascending: false });
  if (clientIds) q = q.in("client_id", clientIds);
  const { data: shares, error } = await q.returns<ShareRow[]>();
  if (error) throw error;
  const out = new Map<string, ClientActivity>();
  if (!shares?.length) return out;

  const { data: choices, error: e2 } = await supabase
    .from("site_trays")
    .select("id, share_id, code, created_at, opened_at, piece_ids, channel")
    .eq("shop_id", shopId)
    .in("share_id", shares.map((s) => s.id))
    .order("created_at", { ascending: false })
    .returns<ChoiceRow[]>();
  if (e2) throw e2;
  const clientOfShare = new Map(shares.map((s) => [s.id, s.client_id]));

  const get = (id: string) => {
    let a = out.get(id);
    if (!a) out.set(id, (a = { trays: [], choices: [], views: 0, lastView: null, waiting: 0 }));
    return a;
  };
  for (const s of shares) {
    const views = s.share_views.map((v) => v.viewed_at).sort();
    const a = get(s.client_id);
    a.trays.push({ id: s.id, token: s.public_token, createdAt: s.created_at, expiresAt: s.expires_at, revoked: !!s.revoked_at, pieceIds: s.piece_ids, views });
    a.views += views.length;
    if (views.length && (!a.lastView || views.at(-1)! > a.lastView)) a.lastView = views.at(-1)!;
  }
  for (const c of choices ?? []) {
    const a = get(clientOfShare.get(c.share_id)!);
    a.choices.push({ id: c.id, code: c.code, createdAt: c.created_at, openedAt: c.opened_at, pieceIds: c.piece_ids, channel: c.channel });
    if (!c.opened_at) a.waiting++;
  }
  return out;
}

export const noActivity = EMPTY;

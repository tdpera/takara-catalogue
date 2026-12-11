import "server-only";
/**
 * Who looks after what, inside the shop: each member can be responsible for whole sections
 * (piece categories) and for single pieces. A piece's own choice wins over its section's:
 * responsible = pieces.assigned_to ?? shop_sections.user_id ?? nobody. Customers never see any
 * of this; it only routes their choices to the right person in the shop.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Locale, Translate } from "@/i18n";
import { CATEGORIES, type Category } from "./ai/shared";
import { formatPhone } from "./phone";
import type { Role } from "./session";

export type StaffMember = {
  userId: string;
  role: Role;
  displayName: string | null;
  phone: string | null;
  createdAt: string;
  /** The categories this person looks after, in catalogue order. */
  sections: Category[];
};

const ROLE_ORDER: Record<Role, number> = { owner: 0, manager: 1, salesperson: 2 };

/** Everyone in the shop (owners, then managers, then salespeople; oldest first), with their sections. */
export async function loadStaff(supabase: SupabaseClient, shopId: string): Promise<StaffMember[]> {
  const [members, sections] = await Promise.all([
    supabase.from("shop_members").select("user_id, role, created_at").eq("shop_id", shopId).returns<{ user_id: string; role: Role; created_at: string }[]>(),
    supabase.from("shop_sections").select("category, user_id").eq("shop_id", shopId).returns<{ category: Category; user_id: string }[]>(),
  ]);
  if (members.error) throw members.error;
  if (sections.error) throw sections.error;
  const ids = (members.data ?? []).map((m) => m.user_id);
  const { data: profiles, error } = ids.length
    ? await supabase.from("profiles").select("user_id, display_name, phone").in("user_id", ids).returns<{ user_id: string; display_name: string | null; phone: string | null }[]>()
    : { data: [], error: null };
  if (error) throw error;
  const profile = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const order = (c: Category) => CATEGORIES.indexOf(c);
  return (members.data ?? [])
    .map((m): StaffMember => ({
      userId: m.user_id,
      role: m.role,
      displayName: profile.get(m.user_id)?.display_name?.trim() || null,
      phone: profile.get(m.user_id)?.phone ?? null,
      createdAt: m.created_at,
      sections: (sections.data ?? []).filter((s) => s.user_id === m.user_id).map((s) => s.category).sort((a, b) => order(a) - order(b)),
    }))
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.createdAt.localeCompare(b.createdAt));
}

/** Who looks after each category (only categories someone has). */
export function sectionOwners(staff: StaffMember[]): Map<Category, string> {
  return new Map(staff.flatMap((m) => m.sections.map((c) => [c, m.userId] as const)));
}

/** A person's name as the team sees it: their display name, else their phone number, else "No name yet". */
export function staffName(m: Pick<StaffMember, "displayName" | "phone"> | null | undefined, t: Translate): string {
  return m?.displayName || (m?.phone ? formatPhone(m.phone) : "") || t("team.noName");
}

/** Names joined for a short line ("Priya, Sana"), with the comma of the language. */
export function joinNames(names: string[], locale: Locale): string {
  return names.join(locale === "ar" ? "، " : ", ");
}

type ResponsibleRow = { piece_id: string; user_id: string };
const PAGE = 1000;
const ID_CHUNK = 150;

/**
 * piece id → the person responsible for it, from the piece_responsible RPC (pieces with nobody
 * are left out). Narrow it to some pieces (e.g. those in customers' choices) or to one person;
 * the RPC is paged, since the API returns at most 1,000 rows at a time.
 */
export async function responsibleMap(
  supabase: SupabaseClient,
  shopId: string,
  only: { pieceIds?: string[]; userId?: string } = {},
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const pull = async (pieceIds?: string[]) => {
    for (let from = 0; ; from += PAGE) {
      let q = supabase.rpc("piece_responsible", { p_shop: shopId });
      if (pieceIds) q = q.in("piece_id", pieceIds);
      if (only.userId) q = q.eq("user_id", only.userId);
      const { data, error } = await q.order("piece_id").range(from, from + PAGE - 1);
      if (error) throw error;
      const rows = (data ?? []) as ResponsibleRow[];
      for (const r of rows) map.set(r.piece_id, r.user_id);
      if (rows.length < PAGE) return;
    }
  };
  if (only.pieceIds) {
    const ids = [...new Set(only.pieceIds)];
    const chunks = Array.from({ length: Math.ceil(ids.length / ID_CHUNK) }, (_, i) => ids.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK));
    await Promise.all(chunks.map((c) => pull(c)));
  } else {
    await pull();
  }
  return map;
}

/** The people responsible for some pieces, each once, in the pieces' order. */
export function responsibleFor(pieceIds: string[], map: Map<string, string>): string[] {
  return [...new Set(pieceIds.flatMap((id) => (map.has(id) ? [map.get(id)!] : [])))];
}

/**
 * "For Priya", "For Priya, Sana", "For you" or "For you and Sana": who a customer's choice is for,
 * from the people responsible for its pieces. Empty when nobody is.
 */
export function forLabel(userIds: string[], viewerId: string, staff: StaffMember[], t: Translate, locale: Locale): string {
  if (userIds.length === 0) return "";
  const byId = new Map(staff.map((m) => [m.userId, m]));
  const others = userIds.filter((id) => id !== viewerId).map((id) => staffName(byId.get(id), t));
  if (others.length === userIds.length) return t("staff.forNames", { names: joinNames(others, locale) });
  return others.length ? t("staff.forYouAnd", { names: joinNames(others, locale) }) : t("staff.forYou");
}

/**
 * PostgREST filter for the pieces one person looks after: given to them, or in one of their
 * sections without anyone of their own. Category names are a fixed list, safe in the filter.
 */
export function responsibleFilter(userId: string, sections: Category[]): string {
  const own = `assigned_to.eq.${userId}`;
  return sections.length ? `${own},and(assigned_to.is.null,category.in.(${sections.join(",")}))` : own;
}

/** How many unsold pieces each person looks after (one small count per member: teams are small). */
export async function responsibleCounts(supabase: SupabaseClient, shopId: string, staff: StaffMember[]): Promise<Map<string, number>> {
  const counts = await Promise.all(
    staff.map(async (m) => {
      const { count, error } = await supabase
        .from("pieces")
        .select("id", { count: "exact", head: true })
        .eq("shop_id", shopId)
        .neq("status", "sold")
        .or(responsibleFilter(m.userId, m.sections));
      if (error) throw error;
      return [m.userId, count ?? 0] as const;
    }),
  );
  return new Map(counts);
}

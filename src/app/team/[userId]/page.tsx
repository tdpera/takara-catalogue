import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireShop } from "@/lib/session";
import { formatPhone } from "@/lib/phone";
import { formatDubaiDateTime } from "@/lib/format";
import { sign } from "@/lib/catalogue";
import { CATEGORIES } from "@/lib/ai/shared";
import { loadStaff, responsibleFilter, responsibleMap, sectionOwners, staffName } from "@/lib/staff";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { Avatar } from "@/components/Avatar";
import { card } from "@/components/ui";
import { IconBack, IconChat, IconChevron, IconTray } from "@/components/icons";
import { PieceTiles, TILE_COLS, tileThumb, type TileRow } from "@/components/staff/PieceTiles";
import { SectionToggles, type SectionRow } from "./SectionToggles";

export const metadata: Metadata = { title: "Team member" };

type TrayRow = { id: string; code: string; piece_ids: string[]; channel: "whatsapp" | "in_store"; created_at: string; opened_at: string | null };

const RESPONSIBLE_SHOWN = 24;
const PHOTOGRAPHED_SHOWN = 6;

/**
 * One person in the shop: the sections and pieces they look after, what they photographed, and
 * the customers' choices that are for them. Owners and managers give them sections here.
 */
export default async function TeamMemberPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!z.uuid().safeParse(userId).success) notFound();
  const { supabase, user, memberships, current, isAdmin } = await requireShop();
  const { t, locale } = await getT();
  const shopId = current.shop_id;
  const staff = await loadStaff(supabase, shopId);
  const member = staff.find((m) => m.userId === userId);
  if (!member) notFound();
  const self = userId === user.id;
  const name = staffName(member, t);
  const byId = new Map(staff.map((m) => [m.userId, m]));
  const holders = sectionOwners(staff);

  const since = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
  const [responsible, photographed, trays] = await Promise.all([
    supabase
      .from("pieces")
      .select(TILE_COLS, { count: "exact" })
      .eq("shop_id", shopId)
      .neq("status", "sold")
      .or(responsibleFilter(userId, member.sections))
      .order("created_at", { ascending: false })
      .limit(RESPONSIBLE_SHOWN)
      .returns<TileRow[]>(),
    supabase
      .from("pieces")
      .select(TILE_COLS, { count: "exact" })
      .eq("shop_id", shopId)
      .eq("created_by", userId)
      .order("created_at", { ascending: false })
      .limit(PHOTOGRAPHED_SHOWN)
      .returns<TileRow[]>(),
    supabase
      .from("site_trays")
      .select("id, code, piece_ids, channel, created_at, opened_at")
      .eq("shop_id", shopId)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(60)
      .returns<TrayRow[]>(),
  ]);
  if (responsible.error) throw responsible.error;
  if (photographed.error) throw photographed.error;
  if (trays.error) throw trays.error;

  // Customers' choices with at least one of their pieces.
  const theirs = await responsibleMap(supabase, shopId, { pieceIds: (trays.data ?? []).flatMap((x) => x.piece_ids), userId });
  const enquiries = (trays.data ?? []).filter((x) => x.piece_ids.some((id) => theirs.has(id)));

  const respPieces = responsible.data ?? [];
  const photoPieces = photographed.data ?? [];
  const urls = await sign([...respPieces, ...photoPieces].map(tileThumb));
  const respCount = responsible.count ?? respPieces.length;
  const photoCount = photographed.count ?? photoPieces.length;

  const rows: SectionRow[] = CATEGORIES.map((c) => {
    const holder = holders.get(c) ?? null;
    return { category: c, holder, holderName: holder && holder !== userId ? staffName(byId.get(holder), t) : null };
  });

  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6 pb-28">
        <Link href="/team" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <IconBack size={18} className="rtl:rotate-180" /> {t("team.title")}
        </Link>

        <div className="flex items-center gap-4">
          <Avatar name={member.displayName} size={64} />
          <div className="min-w-0">
            <h1 className="font-display text-[2rem] leading-tight [overflow-wrap:anywhere]">
              {name} {self && <span className="text-[1.1rem] text-muted">({t("team.you")})</span>}
            </h1>
            <p className="text-sm text-muted">
              {t(`roles.${member.role}`)}
              {member.phone && member.displayName && (
                <> · <span dir="ltr" className="num">{formatPhone(member.phone)}</span></>
              )}
            </p>
          </div>
        </div>

        <section className={card} aria-labelledby="sections-h">
          <h2 id="sections-h" className="eyebrow">{t("staff.sections")}</h2>
          {isAdmin ? (
            <>
              <p className="mt-2 text-sm text-muted">{t("staff.sectionsHint", { name })}</p>
              <div className="mt-2">
                <SectionToggles key={rows.map((r) => r.holder ?? "-").join()} userId={userId} name={name} rows={rows} />
              </div>
            </>
          ) : member.sections.length ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {member.sections.map((c) => (
                <li key={c} className="rounded-[2px] border border-gold-line/60 bg-gold-soft px-2.5 py-1 text-[13px]">{t(`categories.${c}`)}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("staff.noSections")}</p>
          )}
        </section>

        <section className={card} aria-labelledby="resp-h">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="resp-h" className="eyebrow">{t(self ? "staff.piecesTitleYou" : "staff.piecesTitle")}</h2>
            <p className="num text-sm text-muted">{respCount}</p>
          </div>
          <p className="mt-1 mb-3 text-sm text-muted">{t("staff.piecesHint")}</p>
          {respPieces.length ? (
            <>
              <PieceTiles pieces={respPieces} urls={urls} t={t} />
              {respCount > respPieces.length && (
                <p className="mt-3 text-sm text-muted">{t("catalogue.showing", { shown: respPieces.length, count: respCount })}</p>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">{t(isAdmin ? "staff.noPiecesAdmin" : "staff.noPieces")}</p>
          )}
        </section>

        <section className={card} aria-labelledby="photo-h">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="photo-h" className="eyebrow">{t(self ? "staff.photographedYou" : "staff.photographed")}</h2>
            <p className="num text-sm text-muted">{photoCount}</p>
          </div>
          {photoPieces.length ? (
            <div className="mt-3">
              <PieceTiles pieces={photoPieces} urls={urls} t={t} />
              {photoCount > photoPieces.length && (
                <p className="mt-3 text-sm text-muted">{t("catalogue.showing", { shown: photoPieces.length, count: photoCount })}</p>
              )}
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("staff.noPhotographed")}</p>
          )}
        </section>

        <section aria-labelledby="enq-h">
          <h2 id="enq-h" className="eyebrow">{t(self ? "staff.enquiriesYou" : "staff.enquiries")}</h2>
          <p className="mt-1 mb-2 text-sm text-muted">{t("staff.enquiriesHint")}</p>
          {enquiries.length === 0 ? (
            <p className="border-y border-line py-4 text-sm text-muted">{t("staff.noEnquiries")}</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {enquiries.map((x) => (
                <li key={x.id}>
                  <Link href={`/trays/${x.id}`} className="flex min-h-16 items-center gap-4 py-3 hover:bg-surface">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line">
                      {x.channel === "whatsapp" ? <IconChat size={18} /> : <IconTray size={18} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span dir="ltr" className="num block font-semibold tracking-[0.12em]">{x.code}</span>
                      <span className="block text-sm text-muted">
                        {t(x.channel === "whatsapp" ? "trays.viaWhatsApp" : "trays.viaShop")} · {t("staff.theirPieces", { count: x.piece_ids.filter((id) => theirs.has(id)).length, total: x.piece_ids.length })} · {formatDubaiDateTime(x.created_at, locale)}
                      </span>
                    </span>
                    {!x.opened_at && <span className="caps shrink-0 rounded-[2px] bg-gold-soft px-2 py-0.5 text-[10px] font-semibold text-gold">{t("trays.new")}</span>}
                    <IconChevron size={16} className="text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}

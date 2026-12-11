import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireShop } from "@/lib/session";
import { getPiece } from "@/lib/catalogue";
import { getShopPricing } from "@/lib/shop-data";
import { formatDubaiDateTime, formatGrams } from "@/lib/format";
import type { MessageKey } from "@/i18n";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { PriceBreakdown } from "@/components/PriceBreakdown";
import { BackLink } from "@/components/piece/BackLink";
import { PieceMedia } from "@/components/piece/PieceMedia";
import { DescriptionTabs } from "@/components/piece/DescriptionTabs";
import { StatusControl } from "@/components/piece/StatusControl";
import { WebsiteToggle } from "@/components/piece/WebsiteToggle";
import { WhiteControls, type WhiteItem } from "@/components/piece/WhiteControls";
import { Model3dPanel } from "@/components/piece/Model3dPanel";
import type { GalleryPhoto } from "@/components/PhotoGallery";
import { CLASP_NOTE_CATEGORIES } from "@/lib/ai/shared";
import { suggestSoldVia } from "@/lib/sold";
import { siteAddress } from "@/lib/site-host";
import { appOrigin } from "@/lib/site-origin";
import { btn, btnPrimary, card } from "@/components/ui";
import { IconTray } from "@/components/icons";
import { loadStaff, sectionOwners, staffName } from "@/lib/staff";
import { ResponsibleSelect } from "@/components/staff/ResponsibleSelect";

export const metadata: Metadata = { title: "Piece" };

export default async function PiecePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, memberships, current } = await requireShop();
  const { t, locale } = await getT();
  const piece = await getPiece(id);
  if (!piece) notFound();
  const shopId = piece.shop_id;
  const role = memberships.find((m) => m.shop_id === shopId)?.role;
  const canEdit = piece.created_by === user.id || role === "owner" || role === "manager";
  const isAdmin = role === "owner" || role === "manager";
  const [{ rates, vatEnabled }, suggestion, { data: site }, { data: shop }, staff, { data: assigned }] = await Promise.all([
    getShopPricing(shopId),
    piece.status === "sold" || piece.status === "reserved" ? suggestSoldVia(supabase, piece.id) : Promise.resolve(null),
    supabase.from("shop_sites").select("slug, published").eq("shop_id", shopId).maybeSingle<{ slug: string; published: boolean }>(),
    supabase.from("shops").select("model3d_pilot").eq("id", shopId).maybeSingle<{ model3d_pilot: boolean }>(),
    loadStaff(supabase, shopId),
    supabase.from("pieces").select("assigned_to").eq("id", piece.id).maybeSingle<{ assigned_to: string | null }>(),
  ]);
  // Who looks after it (shop-internal): its own person, else its section's.
  const staffById = new Map(staff.map((m) => [m.userId, m]));
  const nameOf = (id: string) => staffName(staffById.get(id), t) + (id === user.id ? ` (${t("team.you")})` : "");
  const assignedTo = assigned?.assigned_to && staffById.has(assigned.assigned_to) ? assigned.assigned_to : null;
  const sectionUser = sectionOwners(staff).get(piece.category) ?? null;
  const responsibleId = assignedTo ?? sectionUser;
  const addedBy = piece.created_by && staffById.has(piece.created_by) ? t("staff.addedBy", { name: nameOf(piece.created_by) }) : null;
  const siteUrl = site?.published ? `${siteAddress(site.slug, await appOrigin())}/p/${piece.sku}` : null;

  // Staff see each photo as customers will (white when it's ready) and can flip to the original.
  const photos: GalleryPhoto[] = piece.photos.map((p) => ({ key: p.id, src: p.full, thumb: p.thumb, part: p.part, original: p.original ? { src: p.original.full, thumb: p.original.thumb } : null }));
  const whiteItems: WhiteItem[] = [
    ...piece.photos
      .filter((p) => p.clean.status !== "none")
      .map((p): WhiteItem => ({ id: p.id, kind: "photo", part: p.part, thumb: p.thumb, status: p.clean.status, useClean: p.clean.useClean })),
    ...(piece.hd && piece.hd.status !== "none"
      ? [{ id: piece.hd.id, kind: "hd" as const, part: "main", thumb: piece.hd.urls[0] ?? null, status: piece.hd.status, useClean: piece.hd.useClean, done: piece.hd.done, frames: piece.hd.frames }]
      : []),
  ];
  const noClaspPhoto = (CLASP_NOTE_CATEGORIES as readonly string[]).includes(piece.category) && !piece.photos.some((p) => p.part === "clasp");
  const pilot = !!shop?.model3d_pilot && isAdmin;

  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-5xl px-4 pt-2 pb-16">
        <BackLink pieceId={piece.id} label={t("piece.back")} />
        <div className="mt-1 grid gap-6 md:grid-cols-[1.1fr_1fr] md:items-start md:gap-10">
          <div className="md:sticky md:top-32">
            <PieceMedia
              name={piece.name}
              photos={photos}
              spin={piece.spin}
              hd={piece.hd ? { frames: piece.hd.frames, urls: piece.hd.urls } : null}
              model={piece.model?.url ? { url: piece.model.url } : null}
            />
            {noClaspPhoto && (
              <p className="mt-3 flex flex-wrap items-center justify-center gap-x-2 text-center text-sm text-muted">
                <span>{t("closeup.noClaspNote")}</span>
                {canEdit && (
                  <Link href={`/p/${piece.id}/edit#closeups`} className="underline underline-offset-4 hover:text-ink">
                    {t("closeup.addClasp")}
                  </Link>
                )}
              </p>
            )}
          </div>

          <div className="space-y-5">
            <div>
              <p className="eyebrow">
                {t(`categories.${piece.category}` as MessageKey)} · <span dir="ltr">{piece.sku}</span>
              </p>
              <h1 className="mt-2 font-display text-[2.3rem] leading-[1.08] [overflow-wrap:anywhere]">{piece.name}</h1>
              <ul className="mt-3 flex flex-wrap gap-2 text-sm">
                <li dir="ltr" className="num rounded-[2px] border border-gold-line/60 bg-gold-soft px-2.5 py-1 text-[13px]">{piece.karat}K</li>
                <li dir="ltr" className="num rounded-[2px] border border-line px-2.5 py-1 text-[13px]">{formatGrams(piece.gross_g)}</li>
                {piece.status !== "in_stock" && (
                  <li className="caps rounded-[2px] border border-warn/40 bg-warn-soft px-2.5 py-1 text-[11px] font-semibold text-warn">{t(`status.${piece.status}`)}</li>
                )}
              </ul>
            </div>

            <section aria-labelledby="price-h" className={card}>
              <h2 id="price-h" className="sr-only">{t("piece.price")}</h2>
              <PriceBreakdown piece={piece} rates={rates} vatEnabled={vatEnabled} variant="headline" />
            </section>

            <div className="flex gap-2">
              {piece.status !== "sold" && (
                <Link href={`/share?ids=${piece.id}`} className={btnPrimary + " flex-1"}>
                  <IconTray size={18} /> {t("catalogue.share")}
                </Link>
              )}
              {canEdit && (
                <Link href={`/p/${piece.id}/edit`} className={btn + " flex-1"}>
                  {t("piece.edit")}
                </Link>
              )}
            </div>

            <section className={card}>
              <StatusControl pieceId={piece.id} status={piece.status} soldVia={piece.sold_via} suggestion={suggestion} />
            </section>

            <section aria-labelledby="staff-h" className={card}>
              <h2 id="staff-h" className="sr-only">{t("staff.pieceHeading")}</h2>
              {isAdmin ? (
                <ResponsibleSelect
                  pieceId={piece.id}
                  value={assignedTo}
                  sectionName={sectionUser ? nameOf(sectionUser) : null}
                  options={staff.map((m) => ({ id: m.userId, name: nameOf(m.userId) }))}
                >
                  {addedBy && <span className="text-muted">· {addedBy}</span>}
                </ResponsibleSelect>
              ) : (
                <p className="text-[15px]">
                  {t("staff.responsibleLine", { name: responsibleId ? nameOf(responsibleId) : t("staff.nobody") })}
                  {addedBy && <span className="text-muted"> · {addedBy}</span>}
                </p>
              )}
            </section>

            {site && (isAdmin || piece.on_website) && (
              <section className={card}>
                <WebsiteToggle pieceId={piece.id} on={piece.on_website} canChange={isAdmin} url={piece.on_website && piece.status !== "sold" ? siteUrl : null} />
              </section>
            )}

            {whiteItems.length > 0 && (
              <section className={card}>
                <WhiteControls pieceId={piece.id} shopId={shopId} items={whiteItems} canEdit={canEdit} />
              </section>
            )}

            {pilot && (
              <section className={card}>
                <Model3dPanel pieceId={piece.id} model={piece.model ? { id: piece.model.id, job: piece.model.job, showCustomers: piece.model.showCustomers } : null} hasVideo={piece.hasVideo} />
              </section>
            )}

            <section aria-labelledby="desc-h" className={card}>
              <h2 id="desc-h" className="eyebrow mb-3">{t("piece.description")}</h2>
              <DescriptionTabs descriptions={piece.descriptions ?? {}} />
            </section>

            <p className="text-center text-sm text-muted">
              {t("piece.added")} <span>{formatDubaiDateTime(piece.created_at, locale)}</span>
            </p>
          </div>
        </div>
      </main>
    </>
  );
}

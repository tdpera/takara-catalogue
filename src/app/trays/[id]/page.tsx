import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireShop } from "@/lib/session";
import { getT } from "@/i18n/server";
import { sign } from "@/lib/catalogue";
import { getShopPricing } from "@/lib/shop-data";
import { priceOf, type Karat } from "@/lib/pricing";
import { formatAED, formatDubaiDateTime, formatGrams } from "@/lib/format";
import { isLocale, makeT, type MessageKey } from "@/i18n";
import { whatsappLink } from "@/lib/share-message";
import { btn } from "@/components/ui";
import { AppHeader } from "@/components/AppHeader";
import { IconBack, IconChat } from "@/components/icons";
import { SellButton } from "../SellButton";
import { orderedPhotos, shownPhoto, type MediaRecord } from "@/lib/media-view";
import { forLabel, loadStaff, responsibleFor, responsibleMap } from "@/lib/staff";

export const metadata: Metadata = { title: "Tray" };

type PieceRow = {
  id: string; sku: string; name: string; category: string; karat: Karat; gross_g: number; stone_g: number;
  making_per_g: number; making_flat: number | null; extras_aed: number; status: "in_stock" | "reserved" | "sold"; sold_via: string | null;
  piece_media: MediaRecord[];
};

export default async function TrayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, user, memberships, current } = await requireShop();
  const { t, locale } = await getT();
  const { data: tray } = await supabase
    .from("site_trays")
    .select("id, shop_id, code, piece_ids, channel, created_at, opened_at, share_id, note")
    .eq("id", id)
    .maybeSingle<{ id: string; shop_id: string; code: string; piece_ids: string[]; channel: "whatsapp" | "in_store"; created_at: string; opened_at: string | null; share_id: string | null; note: string | null }>();
  if (!tray) notFound();
  // A reply to a tray someone in the shop sent: name the client for the salesperson who sent it
  // (clients are private to whoever added them, so others just see "a reply to a tray you sent").
  const { data: sentTray } = tray.share_id
    ? await supabase.from("shares").select("client:clients(name, phone, language)").eq("id", tray.share_id).maybeSingle<{ client: { name: string; phone: string | null; language: string | null } | null }>()
    : { data: null };
  const client = sentTray?.client ?? null;
  // The client's message, and a reply the salesperson sends themselves, in the client's language.
  const greeting = client?.phone && tray.note
    ? makeT(isLocale(client.language) ? client.language : "en")("trays.replyGreeting", { name: client.name, code: tray.code, shop: current.shop.name })
    : null;
  const { data: rows } = await supabase
    .from("pieces")
    .select("id, sku, name, category, karat, gross_g, stone_g, making_per_g, making_flat, extras_aed, status, sold_via, piece_media(id, type, part, storage_path, thumb_path, sort_order, created_at, clean_path, clean_thumb_path, clean_status, use_clean)")
    .in("id", tray.piece_ids)
    .returns<PieceRow[]>();
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  const pieces = tray.piece_ids.flatMap((pid) => (byId.has(pid) ? [byId.get(pid)!] : []));
  const thumbOf = (p: PieceRow) => {
    const m = orderedPhotos(p.piece_media)[0];
    return m ? shownPhoto(m).thumb : null;
  };
  const [urls, { rates, vatEnabled }, staff, responsible] = await Promise.all([
    sign(pieces.map(thumbOf)),
    getShopPricing(tray.shop_id),
    loadStaff(supabase, tray.shop_id),
    responsibleMap(supabase, tray.shop_id, { pieceIds: tray.piece_ids }),
  ]);
  // Who the choice is for (shop-internal): the people responsible for its pieces.
  const forText = forLabel(responsibleFor(tray.piece_ids, responsible), user.id, staff, t, locale);

  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6 pb-28">
        <Link href="/trays" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <IconBack size={18} className="rtl:rotate-180" /> {t("trays.title")}
        </Link>
        <div className="text-center">
          <p className="eyebrow">
            {tray.share_id ? (sentTray?.client?.name ? t("trays.replyFrom", { name: sentTray.client.name }) : t("trays.replyToSent")) : t("trays.fromWebsite")} · {t(tray.channel === "whatsapp" ? "trays.viaWhatsApp" : "trays.viaShop")}
          </p>
          <h1 dir="ltr" className="num mt-2 font-display text-[2.8rem] leading-none tracking-[0.16em]">{tray.code}</h1>
          <p className="mt-3 text-sm text-muted">
            {t("trays.created", { time: formatDubaiDateTime(tray.created_at, locale) })}
            {tray.opened_at && <> · {t("trays.opened", { time: formatDubaiDateTime(tray.opened_at, locale) })}</>}
          </p>
          {forText && (
            <p className="mt-3">
              <span className="inline-block rounded-[2px] border border-gold-line/60 bg-gold-soft px-2.5 py-1 text-[13px] font-medium text-ink">{forText}</span>
            </p>
          )}
        </div>
        <ol className="divide-y divide-line border-y border-line">
          {pieces.map((p, i) => {
            const pr = priceOf(p, rates, vatEnabled);
            const thumb = thumbOf(p);
            const pieceFor = forLabel(responsibleFor([p.id], responsible), user.id, staff, t, locale);
            return (
              <li key={p.id} className="flex items-center gap-3.5 py-3">
                <span aria-hidden="true" className="num w-5 text-center text-sm text-muted">{i + 1}</span>
                <Link href={`/p/${p.id}`} aria-hidden="true" tabIndex={-1} className="size-18 shrink-0 overflow-hidden bg-tile">
                  {thumb && urls.has(thumb) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={urls.get(thumb)!} alt="" width={144} height={144} className="size-full object-cover" />
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/p/${p.id}`} className="line-clamp-2 font-display text-[16.5px] leading-snug hover:underline">{p.name}</Link>
                  <p className="text-[12px] font-medium tracking-[0.05em] text-muted">
                    <span dir="ltr" className="num">{p.karat}K · {formatGrams(p.gross_g)} · {p.sku}</span> · {t(`categories.${p.category}` as MessageKey)}
                  </p>
                  {pieceFor && <p className="text-[12px] text-muted">{pieceFor}</p>}
                  {p.status !== "sold" && pr.ok && <p dir="ltr" className="num mt-0.5 text-start text-[14.5px] font-semibold">{formatAED(pr.price.totalWhole)}</p>}
                </div>
                {p.status === "sold" ? (
                  <span className="caps shrink-0 rounded-[2px] bg-ink px-2 py-1 text-[10px] font-semibold text-paper">
                    {t(p.sold_via === "tray" ? "trays.soldHere" : "status.sold")}
                  </span>
                ) : (
                  <SellButton trayId={tray.id} pieceId={p.id} name={p.name} />
                )}
              </li>
            );
          })}
        </ol>
        {pieces.length < tray.piece_ids.length && <p className="text-sm text-muted">{t("trays.missing")}</p>}

        {tray.note && (
          <section aria-labelledby="msg-h" className="space-y-3" data-client-message>
            <h2 id="msg-h" className="eyebrow">{t("trays.clientMessage")}</h2>
            <figure className="rounded-[2px] border border-line bg-surface p-4">
              <blockquote dir="auto" className="text-[16px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{tray.note}</blockquote>
              <figcaption className="mt-2 text-[13px] text-muted">
                {client && <>{t("trays.messageFrom", { name: client.name })} · </>}
                {formatDubaiDateTime(tray.created_at, locale)}
              </figcaption>
            </figure>
            {client?.phone && greeting ? (
              <div className="flex flex-wrap gap-2.5">
                <a
                  href={whatsappLink(client.phone, greeting)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="caps inline-flex min-h-11 items-center justify-center gap-2 rounded-[2px] bg-[#1f6f4a] px-4 text-[12px] font-semibold text-white hover:opacity-90"
                >
                  <IconChat size={17} /> {t("trays.replyWhatsApp")}
                </a>
                <a href={`tel:${client.phone}`} className={btn}>
                  {t("trays.callClient")} <span dir="ltr" className="num">{client.phone}</span>
                </a>
              </div>
            ) : (
              <p className="text-sm text-muted">{t("trays.replyInPerson")}</p>
            )}
          </section>
        )}
      </main>
    </>
  );
}

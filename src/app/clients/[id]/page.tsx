import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireShop } from "@/lib/session";
import { loadClientActivity, noActivity } from "@/lib/client-activity";
import { formatPhone } from "@/lib/phone";
import { formatDubaiDateTime } from "@/lib/format";
import { appOrigin } from "@/lib/site-origin";
import { LOCALE_NAMES, type Locale } from "@/i18n";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { Avatar } from "@/components/Avatar";
import { IconBack } from "@/components/icons";

export const metadata: Metadata = { title: "Client" };

/**
 * One client's interest: the trays you sent them, how many times they opened each link (and when),
 * and the pieces they chose. Private to the salesperson who added the client, like the list.
 */
export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase, memberships, current } = await requireShop();
  const { t, locale } = await getT();
  const { data: client } = await supabase
    .from("clients")
    .select("id, name, phone, language, preferences")
    .eq("id", id)
    .eq("shop_id", current.shop_id)
    .maybeSingle<{ id: string; name: string; phone: string | null; language: Locale; preferences: string | null }>();
  if (!client) notFound();
  const a = (await loadClientActivity(supabase, current.shop_id, [id])).get(id) ?? noActivity;

  const pieceIds = [...new Set(a.choices.flatMap((c) => c.pieceIds))];
  const { data: pieces } = pieceIds.length
    ? await supabase.from("pieces").select("id, name, sku").in("id", pieceIds).returns<{ id: string; name: string; sku: string }[]>()
    : { data: [] };
  const names = new Map((pieces ?? []).map((p) => [p.id, p.name]));
  const when = (iso: string) => formatDubaiDateTime(iso, locale as Locale);
  const base = await appOrigin();

  type Item = { at: string; key: string; node: React.ReactNode };
  const items: Item[] = [
    ...a.trays.flatMap((tr) => [
      {
        at: tr.createdAt,
        key: "s" + tr.id,
        node: (
          <>
            <p>{tr.pieceIds.length === 1 ? t("clients.sentOne") : t("clients.sent", { count: tr.pieceIds.length })}</p>
            <a href={`${base}/s/${tr.token}`} target="_blank" rel="noopener" className="text-sm font-semibold text-gold underline underline-offset-4">
              {t("clients.viewTray")}
            </a>
          </>
        ),
      },
      ...tr.views.map((v, i) => ({ at: v, key: `v${tr.id}${i}`, node: <p className="text-live">{t("clients.openedTray")}</p> })),
    ]),
    ...a.choices.map((c) => ({
      at: c.createdAt,
      key: "c" + c.id,
      node: (
        <>
          <p className="font-medium">
            {c.pieceIds.length === 1 ? t("clients.choseOne") : t("clients.chose", { count: c.pieceIds.length })}
            {!c.openedAt && <span className="ms-2 rounded-full bg-gold-soft px-2 text-[12px] font-semibold text-gold">{t("clients.new")}</span>}
          </p>
          <p className="text-sm text-muted">{c.pieceIds.map((p) => names.get(p)).filter(Boolean).join(", ")}</p>
          <Link href={`/trays/${c.id}`} className="text-sm font-semibold text-gold underline underline-offset-4">{t("clients.viewChoice")}</Link>
        </>
      ),
    })),
  ].sort((x, y) => (x.at < y.at ? 1 : -1));

  const stat = (label: string, value: string | number, sub?: string) => (
    <div className="rounded-[2px] border border-line bg-surface p-4 text-center">
      <p className="eyebrow">{label}</p>
      <p className="num mt-1 font-display text-[2rem] leading-none">{value}</p>
      {sub && <p className="mt-1.5 text-[12px] text-muted">{sub}</p>}
    </div>
  );

  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6 pb-28">
        <Link href="/clients" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <IconBack size={18} className="rtl:rotate-180" /> {t("clients.back")}
        </Link>
        <div className="flex items-center gap-4">
          <Avatar name={client.name} size={56} />
          <div className="min-w-0">
            <h1 className="font-display text-[2rem] leading-tight">{client.name}</h1>
            <p className="text-sm text-muted">
              {LOCALE_NAMES[client.language]}
              {client.phone && (
                <>
                  {" · "}
                  <span dir="ltr" className="num">{formatPhone(client.phone)}</span>
                </>
              )}
            </p>
          </div>
        </div>
        {client.preferences && <p className="text-[15px]">{client.preferences}</p>}

        <section aria-labelledby="interest-h" className="space-y-3">
          <h2 id="interest-h" className="font-display text-xl">{t("clients.interest")}</h2>
          <div className="grid grid-cols-3 gap-2">
            {stat(t("clients.traysSent"), a.trays.length)}
            {stat(t("clients.linkOpens"), a.views, a.lastView ? t("clients.lastOpened", { date: when(a.lastView) }) : t("clients.notOpened"))}
            {stat(t("clients.enquiries"), a.choices.length, a.waiting ? `${a.waiting} ${t("clients.new")}` : undefined)}
          </div>
        </section>

        <section aria-labelledby="activity-h" className="space-y-3">
          <h2 id="activity-h" className="font-display text-xl">{t("clients.timeline")}</h2>
          {items.length === 0 ? (
            <p className="text-muted">{t("clients.noActivity", { name: client.name })}</p>
          ) : (
            <ol className="space-y-0 border-s border-line ps-5">
              {items.map((it) => (
                <li key={it.key} className="relative space-y-0.5 pb-5">
                  <span aria-hidden="true" className="absolute -start-[25px] top-1.5 size-2.5 rounded-full bg-gold ring-4 ring-paper" />
                  <p className="text-[12px] text-muted">{when(it.at)}</p>
                  {it.node}
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { getT } from "@/i18n/server";
import type { ShopStatus } from "@/lib/shop-issues";
import { OwnerPhone, StatusBadge } from "@/components/admin/parts";
import { IconBack } from "@/components/icons";
import { card } from "@/components/ui";
import { Thread } from "@/components/contact/Thread";
import { ReplyForm } from "@/components/contact/ReplyForm";
import { AutoRefresh } from "@/components/contact/AutoRefresh";
import { MESSAGE_COLUMNS, MESSAGE_LIMIT, type SupportMessage } from "@/components/contact/topics";

export const metadata: Metadata = { title: "Messages" };

type ShopHead = { id: string; name: string; status: ShopStatus; is_demo: boolean; owners: { name: string | null; phone: string | null }[] };

/** One shop's conversation, for a Takara admin to read and answer. Opening it marks it read. */
export default async function AdminThread({ params }: { params: Promise<{ shopId: string }> }) {
  const { shopId } = await params;
  if (!z.uuid().safeParse(shopId).success) notFound();
  const { supabase } = await requireUser();
  const { t, locale } = await getT();
  const [{ data: shop, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
    supabase.rpc("admin_shop", { p_shop: shopId }),
    supabase
      .from("support_messages")
      .select(MESSAGE_COLUMNS)
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(MESSAGE_LIMIT)
      .returns<SupportMessage[]>(),
  ]);
  if (e1 || e2) throw e1 ?? e2;
  if (!shop) notFound();
  const s = shop as ShopHead;
  const messages = [...(rows ?? [])].reverse();
  const authorIds = [...new Set(messages.flatMap((m) => (!m.from_takara && m.author_id ? [m.author_id] : [])))];
  // Read now: the inbox and "Needs attention" stop counting these messages as waiting.
  const [, { data: profiles }] = await Promise.all([
    supabase.rpc("mark_support_read", { p_shop: shopId, p_as_takara: true }),
    authorIds.length
      ? supabase.from("profiles").select("user_id, display_name").in("user_id", authorIds).returns<{ user_id: string; display_name: string | null }[]>()
      : Promise.resolve({ data: [] as { user_id: string; display_name: string | null }[] }),
  ]);
  // Staff names only where the database lets Takara see them; otherwise the shop's name.
  const names: Record<string, string> = Object.fromEntries((profiles ?? []).flatMap((p) => (p.display_name ? [[p.user_id, p.display_name]] : [])));
  const version = `${messages.length}:${messages.at(-1)?.id ?? ""}`;
  const owner = s.owners[0];

  return (
    <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <Link href="/admin/messages" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <IconBack size={18} className="rtl:rotate-180" /> {t("contact.allMessages")}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 font-display text-[2.2rem] leading-tight">
            {s.name} <StatusBadge status={s.status} isDemo={s.is_demo} t={t} />
          </h1>
          {owner && (
            <p className="mt-1 text-sm text-muted">
              {t("admin.owner")}: {owner.name ?? t("admin.noName")}
              {owner.phone && <> · <OwnerPhone phone={owner.phone} /></>}
            </p>
          )}
        </div>
        <Link href={`/admin/shops/${s.id}`} className="caps text-[12px] font-semibold text-gold hover:underline">
          {t("contact.openShop")}
        </Link>
      </div>
      <section aria-labelledby="thread-h">
        <h2 id="thread-h" className="sr-only">{t("contact.thread")}</h2>
        {messages.length === 0 ? (
          <p className="rounded-[2px] border border-line bg-surface p-4 text-[15px]">{t("contact.inboxEmpty")}</p>
        ) : (
          <Thread messages={messages} names={names} fallbackName={s.name} mine="takara" t={t} locale={locale} />
        )}
      </section>
      {/* The reply box's label ("Reply to …") names this part of the page. */}
      <div className={card}>
        <ReplyForm shopId={s.id} shopName={s.name} version={version} />
      </div>
      <AutoRefresh version={version} />
    </main>
  );
}

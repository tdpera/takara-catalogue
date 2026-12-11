import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getMemberships, requireShop, requireUser, type Membership } from "@/lib/session";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { AuthShell } from "@/components/AuthShell";
import { EmptyState } from "@/components/EmptyState";
import { IconBack } from "@/components/icons";
import { card } from "@/components/ui";
import { Thread } from "@/components/contact/Thread";
import { Composer } from "@/components/contact/Composer";
import { AutoRefresh } from "@/components/contact/AutoRefresh";
import { MESSAGE_COLUMNS, MESSAGE_LIMIT, type SupportMessage } from "@/components/contact/topics";

export const metadata: Metadata = { title: "Contact Takara" };

type ShopRequest = { id: string; name: string; status: "pending" | "suspended"; role: string };

/**
 * "Contact Takara": the shop's conversation with Takara's team (website changes, problems,
 * questions), answered by people in the Takara dashboard. Works for staff of an open shop (the
 * app's header) and of one waiting for approval or suspended (the welcome screen's layout; the
 * shop comes from ?shop= or the person's only such shop).
 */
export default async function ContactPage({ searchParams }: { searchParams: Promise<{ shop?: string | string[] }> }) {
  const { supabase, user } = await requireUser();
  const { t, locale } = await getT();
  const raw = (await searchParams).shop;
  const wanted = typeof raw === "string" ? raw : undefined;
  const memberships = await getMemberships();

  let active: { memberships: Membership[]; current: Membership } | null = null;
  let closed: ShopRequest | null = null;
  const asked = wanted ? memberships.find((m) => m.shop_id === wanted) : undefined;
  if (asked) {
    active = { memberships, current: asked };
  } else {
    if (wanted || memberships.length === 0) {
      const { data } = await supabase.rpc("my_shop_requests");
      const reqs = (data ?? []) as ShopRequest[];
      closed = reqs.find((r) => r.id === wanted) ?? (memberships.length === 0 ? (reqs[0] ?? null) : null);
    }
    if (!closed) {
      if (memberships.length === 0) redirect("/welcome");
      const { current } = await requireShop();
      active = { memberships, current };
    }
  }
  const shopId = active ? active.current.shop_id : closed!.id;
  const shopName = active ? active.current.shop.name : closed!.name;

  // Opening the page reads Takara's replies: marked before the header counts what's unread.
  const [, { data: rows, error }] = await Promise.all([
    supabase.rpc("mark_support_read", { p_shop: shopId }),
    supabase
      .from("support_messages")
      .select(MESSAGE_COLUMNS)
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(MESSAGE_LIMIT)
      .returns<SupportMessage[]>(),
  ]);
  if (error) throw error;
  const messages = [...(rows ?? [])].reverse();
  const authorIds = [...new Set(messages.flatMap((m) => (!m.from_takara && m.author_id ? [m.author_id] : [])))];
  const { data: profiles } = authorIds.length
    ? await supabase.from("profiles").select("user_id, display_name").in("user_id", authorIds).returns<{ user_id: string; display_name: string | null }[]>()
    : { data: [] };
  const names: Record<string, string> = Object.fromEntries((profiles ?? []).flatMap((p) => (p.display_name ? [[p.user_id, p.display_name]] : [])));
  names[user.id] ??= t("contact.you");
  const version = `${messages.length}:${messages.at(-1)?.id ?? ""}`;

  const content = (
    <>
      <div>
        <h1 className="font-display text-[2rem] leading-tight">{t("nav.contact")}</h1>
        {closed && <p className="mt-1 font-semibold">{t("contact.forShop", { shop: shopName })}</p>}
        <p className="mt-1 text-muted">{t("contact.intro")}</p>
      </div>
      <section aria-labelledby="thread-h">
        <h2 id="thread-h" className="sr-only">{t("contact.thread")}</h2>
        {messages.length === 0 ? (
          <EmptyState title={t("contact.empty")}>{t("contact.emptyHint")}</EmptyState>
        ) : (
          <Thread messages={messages} names={names} fallbackName={t("contact.staff")} mine="shop" t={t} locale={locale} />
        )}
      </section>
      <section aria-labelledby="write-h" className={card}>
        <h2 id="write-h" className="eyebrow mb-3">{t("contact.write")}</h2>
        <Composer shopId={shopId} version={version} scrollToEnd={messages.length > 3} />
      </section>
      <AutoRefresh version={version} />
    </>
  );

  if (active) {
    return (
      <>
        <AppHeader memberships={active.memberships} current={active.current} />
        <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6 pb-28">{content}</main>
      </>
    );
  }
  return (
    <AuthShell>
      <Link
        href={memberships.length ? "/shop" : "/welcome"}
        className="-mt-2 mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
      >
        <IconBack size={18} className="rtl:rotate-180" /> {t("common.back")}
      </Link>
      <div className="space-y-6">{content}</div>
    </AuthShell>
  );
}

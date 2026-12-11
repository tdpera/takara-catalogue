import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { getT } from "@/i18n/server";
import { formatDubaiDateTime } from "@/lib/format";
import { IconBack } from "@/components/icons";
import { AutoRefresh } from "@/components/contact/AutoRefresh";

export const metadata: Metadata = { title: "Messages" };

type InboxRow = { shop_id: string; shop_name: string; last_body: string; last_at: string; last_from_takara: boolean; waiting: number };

/** Takara's inbox: every shop that has written or been written to, newest conversation first. */
export default async function AdminMessages() {
  const { supabase } = await requireUser();
  const { t, locale } = await getT();
  const { data, error } = await supabase.rpc("admin_support_inbox");
  if (error) throw error;
  const rows = (data ?? []) as InboxRow[];
  const version = `${rows.length}:${rows[0]?.last_at ?? ""}:${rows.reduce((n, r) => n + r.waiting, 0)}`;

  return (
    <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <Link href="/admin" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <IconBack size={18} className="rtl:rotate-180" /> {t("admin.title")}
      </Link>
      <div>
        <h1 className="font-display text-[2.2rem] leading-tight">{t("contact.inboxTitle")}</h1>
        <p className="mt-1 text-muted">{t("contact.inboxIntro")}</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-[2px] border border-line bg-surface p-4 text-[15px]">{t("contact.inboxEmpty")}</p>
      ) : (
        <ul aria-label={t("contact.inboxTitle")} className="divide-y divide-line rounded-[2px] border border-line bg-surface">
          {rows.map((r) => {
            const preview = r.last_body.replace(/\s+/g, " ").slice(0, 160);
            return (
              <li key={r.shop_id}>
                <Link href={`/admin/messages/${r.shop_id}`} className="flex min-h-11 items-start gap-3 px-4 py-3 hover:bg-paper">
                  <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${r.waiting > 0 ? "bg-danger" : "bg-line"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold">{r.shop_name}</span>
                      {r.waiting > 0 && (
                        <span className="rounded-[2px] bg-warn-soft px-1.5 py-0.5 text-[12px] font-semibold text-warn">
                          {t("contact.waitingN", { count: r.waiting })}
                        </span>
                      )}
                    </span>
                    <span dir="auto" className="mt-0.5 block truncate text-start text-[14px] text-muted">
                      {r.last_from_takara ? t("contact.lastFromTakara", { text: preview }) : preview}
                    </span>
                  </span>
                  <time dateTime={r.last_at} className="shrink-0 pt-0.5 text-[12px] whitespace-nowrap text-muted">
                    {formatDubaiDateTime(r.last_at, locale)}
                  </time>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <AutoRefresh version={version} />
    </main>
  );
}

/**
 * One shop's conversation with Takara, oldest first. Each side keeps its colour (Takara's replies
 * on gold), and the reader's own side sits at the end of the line: the shop's messages for shop
 * staff, Takara's for Takara admins. Server-rendered; the page refreshes it.
 */
import type { Locale, Translate } from "@/i18n";
import { formatDubaiDateTime } from "@/lib/format";
import { Logo } from "@/components/icons";
import { TOPIC_LABEL, type SupportMessage } from "./topics";

export function Thread({
  messages,
  names,
  fallbackName,
  mine,
  t,
  locale,
}: {
  messages: SupportMessage[];
  /** Display names of the shop's authors, by user id. */
  names: Record<string, string>;
  /** For a shop author whose name can't be shown. */
  fallbackName: string;
  /** Which side is the reader's own. */
  mine: "shop" | "takara";
  t: Translate;
  locale: Locale;
}) {
  return (
    <ol className="space-y-4">
      {messages.map((m) => {
        const own = m.from_takara === (mine === "takara");
        const who = m.from_takara ? t("contact.takara") : (m.author_id && names[m.author_id]) || fallbackName;
        return (
          <li key={m.id} className={`flex flex-col ${own ? "items-end" : "items-start"}`}>
            <p className="mb-1 flex items-center gap-1.5 px-0.5 text-[12px] text-muted">
              {m.from_takara && <Logo size={14} />}
              <span className="font-semibold text-ink">{who}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={m.created_at}>{formatDubaiDateTime(m.created_at, locale)}</time>
            </p>
            <div
              className={`max-w-[88%] rounded-[3px] border px-3.5 py-2.5 sm:max-w-[75%] ${
                m.from_takara ? "border-gold-line/60 bg-gold-soft/60" : "border-line bg-surface"
              }`}
            >
              {m.topic && (
                <p className="mb-1 text-[12px] font-semibold text-muted">{t(TOPIC_LABEL[m.topic])}</p>
              )}
              <p dir="auto" className="text-start text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                {m.body}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

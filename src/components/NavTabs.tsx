"use client";
/**
 * Navigation. Phones get a bottom tab bar (in thumb reach) with a round ink Add button in the
 * middle and a short gold line over the current tab; tablets and desktops get a centred row of
 * text links under the shop name, underlined when current. The bottom bar is hidden on focused
 * task screens that have their own bottom bar (adding and editing a piece).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { IconCoins, IconGrid, IconPlus, IconStore, IconTray, IconUsers } from "./icons";

// Wider screens show every section; phones keep four tabs and the Add button, with gold rates
// inside Shop (today's rates are on every screen anyway, under the header).
const TABS = [
  { href: "/", key: "nav.catalogue", Icon: IconGrid },
  { href: "/trays", key: "nav.trays", Icon: IconTray },
  { href: "/clients", key: "nav.clients", Icon: IconUsers },
  { href: "/rates", key: "nav.rates", Icon: IconCoins },
  { href: "/shop", key: "nav.shop", Icon: IconStore },
] as const satisfies readonly { href: string; key: MessageKey; Icon: unknown }[];
const PHONE_TABS = [TABS[0], TABS[1], TABS[2], TABS[4]];

const SHOP_PAGES = ["/shop", "/team", "/website", "/report", "/contact"];
function isActive(href: string, path: string, phone = false) {
  const under = (x: string) => path === x || path.startsWith(x + "/");
  if (href === "/") return path === "/" || path.startsWith("/p/");
  if (href === "/trays") return ["/trays", "/share", "/shares"].some(under);
  if (href === "/shop") return SHOP_PAGES.some(under) || (phone && under("/rates"));
  return under(href);
}

/** Header links for wider screens. */
export function NavTabs() {
  const { t } = useT();
  const path = usePathname();
  return (
    <nav aria-label={t("app.name")} className="hidden md:block">
      <ul className="flex items-center justify-center gap-7 pb-1">
        {TABS.map((tab) => {
          const active = isActive(tab.href, path);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`tab-line caps inline-flex min-h-10 items-center text-[12px] font-semibold transition-colors duration-200 ${active ? "text-ink" : "text-muted hover:text-ink"}`}
              >
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const HIDE_ON = [/^\/add$/, /^\/p\/[^/]+\/edit$/];

/** Bottom tab bar for phones. `unread`: Takara's replies not read yet, shown as a dot on Shop. */
export function BottomNav({ unread = 0 }: { unread?: number }) {
  const { t } = useT();
  const path = usePathname();
  if (HIDE_ON.some((re) => re.test(path))) return null;
  const item = (tab: (typeof TABS)[number]) => {
    const active = isActive(tab.href, path, true);
    return (
      <li key={tab.href} className="flex-1">
        <Link
          href={tab.href}
          aria-current={active ? "page" : undefined}
          className={`caps relative flex min-h-14 flex-col items-center justify-center gap-1 text-[10px] leading-tight font-semibold transition-colors duration-200 ${active ? "nav-mark text-ink" : "text-muted"}`}
        >
          <span className="relative flex">
            <tab.Icon size={21} className={`transition-transform duration-300 ${active ? "-translate-y-px stroke-[1.9]" : "stroke-[1.6]"}`} />
            {tab.href === "/shop" && unread > 0 && (
              <span aria-hidden="true" className="absolute -end-1 -top-0.5 size-2.5 rounded-full bg-gold ring-2 ring-paper" />
            )}
          </span>
          <span className="max-w-full truncate px-0.5">{t(tab.key)}</span>
          {tab.href === "/shop" && unread > 0 && <span className="sr-only">{t("contact.newReply")}</span>}
        </Link>
      </li>
    );
  };
  return (
    <nav
      aria-label={t("app.name")}
      className="bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="mx-auto flex max-w-lg items-center px-1">
        {item(PHONE_TABS[0])}
        {item(PHONE_TABS[1])}
        <li className="flex flex-1 justify-center">
          <Link
            href="/add"
            className="add-btn flex size-12 items-center justify-center rounded-full bg-primary text-on-primary shadow-[0_6px_18px_rgb(22_19_15/0.18)] motion-reduce:transform-none"
          >
            <IconPlus size={22} className="stroke-[2]" />
            <span className="sr-only">{t("home.addPiece")}</span>
          </Link>
        </li>
        {item(PHONE_TABS[2])}
        {item(PHONE_TABS[3])}
      </ul>
    </nav>
  );
}

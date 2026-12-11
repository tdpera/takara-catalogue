import { headers } from "next/headers";
import { isLocale, makeT } from "@/i18n";

/**
 * "This piece isn't on the website", inside the shop's own header and footer: a piece or tray
 * that isn't on the website (any more). The pages render it themselves instead of calling
 * notFound(): the app's loading screen (src/app/loading.tsx) has usually started streaming by
 * then, so notFound() can only switch over in the browser, which logs React error 419.
 * Search engines are told not to index these pages (each page's metadata).
 */
export async function SiteMissing() {
  const h = await headers();
  const slug = h.get("x-site-slug") ?? "";
  const lang = h.get("x-site-lang");
  const t = makeT(isLocale(lang) ? lang : "en");
  const base = h.get("x-site-host") === slug ? "" : `/site/${slug}`;
  return (
    <main id="main" className="mx-auto max-w-xl space-y-4 px-4 py-20 text-center">
      <h1 className="font-display text-[2rem] leading-tight">{t("site.notFound")}</h1>
      <a href={`${base}/#showcase`} className="caps inline-flex min-h-11 items-center rounded-[2px] bg-primary px-5 text-[12.5px] font-semibold text-on-primary">
        {t("site.browse")}
      </a>
    </main>
  );
}

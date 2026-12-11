import type { Metadata } from "next";
import { requireShop } from "@/lib/session";
import { loadClients } from "@/lib/share-data";
import { loadClientActivity } from "@/lib/client-activity";
import { formatPhone } from "@/lib/phone";
import { getT } from "@/i18n/server";
import { AppHeader } from "@/components/AppHeader";
import { ClientsManager } from "./ClientsManager";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage() {
  const { memberships, current, supabase } = await requireShop();
  const { t } = await getT();
  const [clients, activity] = await Promise.all([loadClients(current.shop_id), loadClientActivity(supabase, current.shop_id)]);
  return (
    <>
      <AppHeader memberships={memberships} current={current} />
      <main id="main" className="mx-auto max-w-3xl space-y-4 px-4 pt-4 pb-16">
        <h1 className="font-display text-[2rem] leading-tight">{t("clients.title")}</h1>
        <p className="text-sm text-muted">{t("clients.private")}</p>
        <ClientsManager shopId={current.shop_id} initial={clients.map((c) => {
            const a = activity.get(c.id);
            return { ...c, phoneDisplay: c.phone ? formatPhone(c.phone) : null, trays: a?.trays.length ?? 0, views: a?.views ?? 0, enquiries: a?.choices.length ?? 0, waiting: a?.waiting ?? 0 };
          })} />
      </main>
    </>
  );
}

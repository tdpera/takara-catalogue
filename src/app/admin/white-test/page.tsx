/**
 * /admin/white-test (Takara admins; the admin layout checks): choose the white-background
 * service after comparing both on real photos, and the 3D pilot's service. Shows whether each
 * service's key is set on the server, never the key itself.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { getT } from "@/i18n/server";
import { providerKeySet, WHITE_PROVIDERS, type WhiteProvider } from "@/lib/white/config";
import { COST_PER_IMAGE } from "@/lib/white/providers";
import { serviceKeySet, type Model3dService } from "@/lib/model3d/services";
import { setServices } from "@/app/admin/actions";
import { AdminForm } from "@/components/admin/AdminForm";
import { btn, btnPrimary } from "@/components/ui";
import { IconBack } from "@/components/icons";
import { WhiteTest } from "./WhiteTest";

export const metadata: Metadata = { title: "White backgrounds" };

const NAMES: Record<WhiteProvider, string> = { birefnet: "BiRefNet", photoroom: "Photoroom" };
const SERVICES: { id: Model3dService; name: string; key: string }[] = [
  { id: "vid2scene", name: "vid2scene (Replicate)", key: "REPLICATE_API_TOKEN" },
  { id: "kiri", name: "KIRI Engine", key: "KIRI_API_KEY" },
];
const KEY_NAME: Record<WhiteProvider, string> = { birefnet: "REPLICATE_API_TOKEN", photoroom: "PHOTOROOM_API_KEY" };

export default async function WhiteTestPage() {
  const { supabase } = await requireUser();
  const { t } = await getT();
  const { data: settings } = await supabase
    .from("takara_settings")
    .select("white_provider, model3d_service")
    .maybeSingle<{ white_provider: WhiteProvider | null; model3d_service: Model3dService }>();
  const current = settings?.white_provider ?? null;
  const withKey = WHITE_PROVIDERS.filter(providerKeySet);

  return (
    <main id="main" className="mx-auto max-w-6xl space-y-10 px-4 py-8">
      <Link href="/admin" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <IconBack size={18} className="rtl:rotate-180" /> {t("admin.title")}
      </Link>
      <div>
        <h1 className="font-display text-[2.2rem] leading-tight">{t("whiteTest.title")}</h1>
        <p className="mt-1 max-w-3xl text-muted">{t("whiteTest.intro")}</p>
      </div>

      <section aria-labelledby="svc-h" className="space-y-3">
        <h2 id="svc-h" className="font-display text-[1.6rem] leading-tight">{t("whiteTest.inUse")}</h2>
        <p className="text-[15px]">
          {current ? t("whiteTest.currentIs", { name: NAMES[current] }) : t("whiteTest.currentNone")}
          {current && !providerKeySet(current) && <span className="text-danger"> · {t("whiteTest.keyMissing", { key: KEY_NAME[current] })}</span>}
        </p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {WHITE_PROVIDERS.map((p) => (
            <li key={p} className="space-y-2 rounded-[2px] border border-line bg-surface p-4">
              <p className="font-semibold">{NAMES[p]}</p>
              <p className="text-sm text-muted">
                {t(p === "birefnet" ? "whiteTest.birefnetHint" : "whiteTest.photoroomHint")}{" "}
                <span dir="ltr" className="num">{t("whiteTest.cost", { usd: String(COST_PER_IMAGE[p]) })}</span>
              </p>
              <p className="text-sm">
                {providerKeySet(p) ? t("whiteTest.keySet") : <span className="text-danger">{t("whiteTest.keyMissing", { key: KEY_NAME[p] })}</span>}
              </p>
              {current !== p && (
                <AdminForm action={setServices}>
                  <input type="hidden" name="white" value={p} />
                  <button className={btnPrimary} disabled={!providerKeySet(p)}>{t("whiteTest.useThis")}</button>
                </AdminForm>
              )}
            </li>
          ))}
        </ul>
        {current && (
          <AdminForm action={setServices}>
            <input type="hidden" name="white" value="none" />
            <button className={btn}>{t("whiteTest.turnOff")}</button>
          </AdminForm>
        )}
      </section>

      <section aria-labelledby="cmp-h" className="space-y-3">
        <h2 id="cmp-h" className="font-display text-[1.6rem] leading-tight">{t("whiteTest.compare")}</h2>
        <p className="max-w-3xl text-sm text-muted">{t("whiteTest.compareHint")}</p>
        {withKey.length === 0 ? <p className="text-danger">{t("whiteTest.noKeys")}</p> : <WhiteTest providers={withKey} />}
      </section>

      <section aria-labelledby="m3d-h" className="space-y-3">
        <h2 id="m3d-h" className="font-display text-[1.6rem] leading-tight">{t("whiteTest.model3dTitle")}</h2>
        <p className="max-w-3xl text-sm text-muted">{t("whiteTest.model3dHint")}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {SERVICES.map((s) => (
            <li key={s.id} className="space-y-2 rounded-[2px] border border-line bg-surface p-4">
              <p className="font-semibold">
                {s.name} {settings?.model3d_service === s.id && <span className="caps ms-1 text-[10px] text-live">{t("whiteTest.selected")}</span>}
              </p>
              <p className="text-sm">{serviceKeySet(s.id) ? t("whiteTest.keySet") : <span className="text-danger">{t("whiteTest.keyMissing", { key: s.key })}</span>}</p>
              {settings?.model3d_service !== s.id && (
                <AdminForm action={setServices}>
                  <input type="hidden" name="model3d" value={s.id} />
                  <button className={btn}>{t("whiteTest.useThis")}</button>
                </AdminForm>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

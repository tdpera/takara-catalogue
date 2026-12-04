"use client";
/**
 * Shop owners and managers: put the photos and HD 360°s taken before white backgrounds were
 * switched on onto white too. The work is done by the open app (lib/white/worker.ts), a few
 * photos at a time; the originals are kept.
 */
import { useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import { requestWhiteAll } from "@/app/actions";
import { kickWhite } from "@/lib/white/worker";
import { btn } from "@/components/ui";

export function WhiteAll({ shopId }: { shopId: string }) {
  const { t } = useT();
  const [pending, start] = useTransition();
  const [queued, setQueued] = useState<number | null>(null);
  const [error, setError] = useState(false);
  return (
    <section className="space-y-2 rounded-[2px] border border-line bg-surface p-4">
      <h2 className="font-display text-xl">{t("white.allTitle")}</h2>
      <p className="text-[15px] text-muted">{t("white.allHint")}</p>
      <button
        type="button"
        className={btn}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await requestWhiteAll(shopId);
            setError(!r.ok);
            if (r.ok) {
              setQueued(r.count);
              kickWhite(shopId);
            }
          })
        }
      >
        {t("white.allButton")}
      </button>
      <div aria-live="polite">
        {queued !== null && <p className="text-sm text-live">{queued > 0 ? t("white.allQueued", { count: queued }) : t("white.allNone")}</p>}
        {error && <p role="alert" className="text-sm text-danger">{t("common.error")}</p>}
      </div>
    </section>
  );
}

"use client";
/**
 * The 3D model pilot on the piece page (owners and managers of pilot shops): make a model from
 * the stored turntable video, follow the job (minutes), and choose whether customers see it.
 * The 360° and the close-ups stay the main view; the model is extra.
 */
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import type { ModelJob } from "@/lib/catalogue";
import { setModelPublic } from "@/app/p/[id]/actions";
import { btn } from "@/components/ui";

type Model = { id: string; job: ModelJob | null; showCustomers: boolean } | null;
type Err = "no_video" | "not_configured" | "limit" | "video" | "busy" | "forbidden" | null;

async function post(body: object): Promise<{ status?: string; mediaId?: string; error?: string }> {
  try {
    const r = await fetch("/api/model3d", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return await r.json().catch(() => ({ error: "busy" }));
  } catch {
    return { error: "busy" };
  }
}

export function Model3dPanel({ pieceId, model, hasVideo }: { pieceId: string; model: Model; hasVideo: boolean }) {
  const { t } = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<Err>(null);
  const status = model?.job?.status ?? null;

  const check = useCallback(async () => {
    if (!model) return;
    const r = await post({ action: "check", mediaId: model.id });
    if (r.status && r.status !== "running") router.refresh();
  }, [model, router]);

  // While a model is being built, check every 30 seconds (only while this page is open).
  useEffect(() => {
    if (status !== "running") return;
    void check();
    const id = setInterval(() => document.visibilityState === "visible" && void check(), 30_000);
    return () => clearInterval(id);
  }, [status, check]);

  async function make() {
    setBusy(true);
    setError(null);
    const r = await post({ action: "start", pieceId });
    setBusy(false);
    if (r.error) setError((r.error as Err) ?? "busy");
    else router.refresh();
  }

  const errorText: Record<Exclude<Err, null>, string> = {
    no_video: t("model3d.noVideo"),
    not_configured: t("model3d.notConfigured"),
    limit: t("model3d.limit"),
    video: t("model3d.badVideo"),
    busy: t("common.error"),
    forbidden: t("common.error"),
  };

  return (
    <div className="space-y-3">
      <div>
        <h2 className="eyebrow">{t("model3d.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("model3d.hint")}</p>
      </div>

      {status === "running" ? (
        <p role="status" className="text-sm">{t("model3d.running")}</p>
      ) : status === "failed" ? (
        <p className="text-sm text-danger">{t("model3d.failed")}</p>
      ) : status === "ok" ? (
        <p className="text-sm">{model?.showCustomers ? t("model3d.shown") : t("model3d.ready")}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {status === "running" ? (
          <button type="button" className={btn} onClick={() => void check()}>
            {t("model3d.checkNow")}
          </button>
        ) : (
          <button type="button" className={btn} disabled={busy || !hasVideo} onClick={() => void make()}>
            {busy ? t("model3d.starting") : status ? t("model3d.makeAgain") : t("model3d.make")}
          </button>
        )}
        {status === "ok" && model && (
          <button
            type="button"
            className={btn}
            disabled={pending}
            aria-pressed={model.showCustomers}
            onClick={() =>
              start(async () => {
                const r = await setModelPublic(pieceId, model.id, !model.showCustomers);
                if (!r.ok) setError("busy");
                router.refresh();
              })
            }
          >
            {model.showCustomers ? t("model3d.hide") : t("model3d.show")}
          </button>
        )}
      </div>
      {!hasVideo && <p className="text-sm text-muted">{t("model3d.noVideo")}</p>}
      {error && <p role="alert" className="text-sm text-danger">{errorText[error]}</p>}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{t("model3d.guideTitle")}</summary>
        <ul className="mt-2 list-disc space-y-1 ps-5 text-muted">
          <li>{t("model3d.guide1")}</li>
          <li>{t("model3d.guide2")}</li>
          <li>{t("model3d.guide3")}</li>
          <li>{t("model3d.guide4")}</li>
        </ul>
      </details>
    </div>
  );
}

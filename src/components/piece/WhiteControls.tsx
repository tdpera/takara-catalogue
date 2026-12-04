"use client";
/**
 * Staff controls for white backgrounds on the piece page: whether each photo (and the HD 360°)
 * is on white yet, whether customers see the white version or the original, and "Try again".
 * The original photo, with the scale, is always kept.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { retryWhite, setUseClean } from "@/app/p/[id]/actions";
import { kickWhite, subscribeWhite } from "@/lib/white/worker";
import { btn } from "@/components/ui";

export type WhiteItem = { id: string; kind: "photo" | "hd"; part: string; thumb: string | null; status: string; useClean: boolean; done?: number; frames?: number };

export function WhiteControls({ pieceId, shopId, items, canEdit }: { pieceId: string; shopId: string; items: WhiteItem[]; canEdit: boolean }) {
  const { t } = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const waiting = items.some((i) => i.status === "pending" || i.status === "working");

  // While white versions are being made, follow along and refresh when they're done.
  useEffect(() => {
    if (!waiting) return;
    kickWhite(shopId);
    let last = -1;
    const off = subscribeWhite((n) => {
      setRemaining(n);
      if (last > n) router.refresh();
      last = n;
    });
    const id = setInterval(() => router.refresh(), 15_000);
    return () => {
      off();
      clearInterval(id);
    };
  }, [waiting, shopId, router]);

  if (items.length === 0) return null;
  const run = (fn: () => Promise<{ ok: boolean }>) =>
    start(async () => {
      const r = await fn();
      setError(!r.ok);
      if (r.ok) {
        kickWhite(shopId);
        router.refresh();
      }
    });

  const statusText = (i: WhiteItem) => {
    if (i.status === "ok") return i.useClean ? t("white.status_on") : t("white.status_off");
    if (i.status === "failed") return t("white.status_failed");
    if (i.kind === "hd" && i.frames) return t("white.status_hd", { done: i.done ?? 0, total: i.frames });
    return t("white.status_waiting");
  };

  return (
    <div className="space-y-3">
      <div>
        <h2 className="eyebrow">{t("white.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("white.hint")}</p>
      </div>
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 py-2.5">
            {i.thumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={i.thumb} alt="" className="size-12 shrink-0 rounded-[2px] bg-tile object-cover" />
            ) : (
              <span aria-hidden="true" className="size-12 shrink-0 rounded-[2px] bg-tile" />
            )}
            <span className="me-auto min-w-0">
              <span className="block font-medium">{i.kind === "hd" ? t("white.hd") : t(`gallery.part_${i.part}` as MessageKey)}</span>
              <span className={`block text-sm ${i.status === "failed" ? "text-danger" : "text-muted"}`}>{statusText(i)}</span>
            </span>
            {canEdit && i.status === "ok" && (
              <button type="button" className={btn} disabled={pending} aria-pressed={!i.useClean} onClick={() => run(() => setUseClean(pieceId, i.id, !i.useClean))}>
                {i.useClean ? t("white.useOriginal") : t("white.useWhite")}
              </button>
            )}
            {canEdit && (i.status === "ok" || i.status === "failed") && (
              <button type="button" className={btn} disabled={pending} onClick={() => run(() => retryWhite(pieceId, i.id))}>
                {t("white.retry")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {waiting && remaining > 0 && <p role="status" className="text-sm text-muted">{t("white.working", { count: remaining })}</p>}
      {error && <p role="alert" className="text-sm text-danger">{t("common.error")}</p>}
    </div>
  );
}

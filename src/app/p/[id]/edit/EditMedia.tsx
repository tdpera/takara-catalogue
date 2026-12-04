"use client";
/**
 * Photos on the edit page: the piece's close-ups (remove, or add more), and "Remake 360° in HD"
 * from the turntable video already stored, so older pieces get the sharper 360° without a reshoot.
 * New files go through the upload queue like a new piece's, in their own entry.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { CloseUps, type CloseUp } from "@/components/CloseUps";
import { enqueue, hdMedia } from "@/lib/outbox/queue";
import type { OutboxMedia, OutboxPiece, PieceFields } from "@/lib/outbox/db";
import { extractSpin, SpinExtractError } from "@/lib/capture/spin";
import { deleteCloseUp } from "@/app/p/[id]/actions";
import { btn, btnPrimary } from "@/components/ui";

export type ExistingCloseUp = { id: string; part: string; thumb: string | null };

export function EditMedia({
  pieceId,
  shopId,
  userId,
  sku,
  fields,
  closeUps,
  photoCount,
  videoUrl,
  hasHd,
}: {
  pieceId: string;
  shopId: string;
  userId: string;
  sku: string;
  fields: PieceFields;
  closeUps: ExistingCloseUp[];
  /** Photos the piece has (main and close-ups): new close-ups go after them. */
  photoCount: number;
  videoUrl: string | null;
  hasHd: boolean;
}) {
  const { t } = useT();
  const router = useRouter();
  const [items, setItems] = useState<CloseUp[]>([]);
  const [pending, start] = useTransition();
  const [queued, setQueued] = useState<"closeups" | "hd" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [hdPct, setHdPct] = useState<number | null>(null);
  const partLabel = (p: string) => t(`gallery.part_${p}` as MessageKey);

  async function send(media: OutboxMedia[], blobs: Record<string, Blob>) {
    const entry: OutboxPiece = {
      id: crypto.randomUUID(),
      pieceId,
      userId,
      shopId,
      fields,
      sku,
      createdAt: Date.now(),
      captureMs: 0,
      pieceSaved: true,
      media,
      attempts: 0,
      nextAttemptAt: 0,
    };
    await enqueue(entry, blobs);
  }

  async function uploadCloseUps() {
    setError(null);
    const blobs: Record<string, Blob> = {};
    const media: OutboxMedia[] = items.map((c, i) => {
      blobs[`${c.id}/main`] = c.full;
      blobs[`${c.id}/thumb`] = c.thumb;
      return { id: c.id, kind: "photo", part: c.part, sortOrder: photoCount + i, status: "pending", mainKey: `${c.id}/main`, thumbKey: `${c.id}/thumb`, contentType: "image/jpeg", ext: "jpg", bytes: c.full.size };
    });
    try {
      await send(media, blobs);
    } catch {
      return setError("common.error");
    }
    items.forEach((c) => URL.revokeObjectURL(c.url));
    setItems([]);
    setQueued("closeups");
  }

  async function remakeHd() {
    if (!videoUrl) return;
    setError(null);
    setHdPct(0);
    try {
      const r = await fetch(videoUrl);
      if (!r.ok) throw new SpinExtractError("unreadable");
      const video = await r.blob();
      const s = await extractSpin(video, (f) => setHdPct(Math.round(f * 100)), { hd: true });
      if (!s.hd) throw new SpinExtractError("unreadable");
      const blobs: Record<string, Blob> = {};
      await send([hdMedia(s.hd, blobs)], blobs);
      setQueued("hd");
    } catch (e) {
      setError(e instanceof SpinExtractError ? (`add.spinErr_${e.code}` as MessageKey) : "common.error");
    } finally {
      setHdPct(null);
    }
  }

  return (
    <section aria-labelledby="media-h" className="space-y-5 rounded-3xl bg-surface p-4 shadow-card ring-1 ring-line/70">
      <h2 id="media-h" className="font-display text-xl">{t("edit.media")}</h2>

      {closeUps.length > 0 && (
        <ul className="space-y-2" aria-label={t("closeup.existing")}>
          {closeUps.map((c) => (
            <li key={c.id} className="flex items-center gap-3">
              {c.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.thumb} alt="" className="size-14 shrink-0 rounded-[2px] bg-tile object-cover" />
              ) : (
                <span aria-hidden="true" className="size-14 shrink-0 rounded-[2px] bg-tile" />
              )}
              <span className="me-auto font-medium">{partLabel(c.part)}</span>
              <button
                type="button"
                className={btn}
                disabled={pending}
                aria-label={t("closeup.removeOne", { part: partLabel(c.part) })}
                onClick={() =>
                  window.confirm(t("closeup.confirmRemove")) &&
                  start(async () => {
                    const r = await deleteCloseUp(pieceId, c.id);
                    if (!r.ok) setError("common.error");
                    router.refresh();
                  })
                }
              >
                {t("closeup.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}

      <CloseUps shopId={shopId} pieceId={pieceId} items={items} onChange={setItems} check existing={closeUps.length} />
      {items.length > 0 && (
        <button type="button" className={btnPrimary + " w-full"} onClick={() => void uploadCloseUps()}>
          {t("closeup.upload", { count: items.length })}
        </button>
      )}
      {queued === "closeups" && <p role="status" className="text-sm text-live">{t("closeup.queued")}</p>}

      {videoUrl && (
        <div className="space-y-2 border-t border-line pt-4">
          <p className="font-medium">{t("edit.hdTitle")}</p>
          <p className="text-sm text-muted">{hasHd ? t("edit.hdHasHint") : t("edit.hdHint")}</p>
          {hdPct !== null ? (
            <p role="status" className="text-sm">{t("add.spinWorking", { pct: hdPct })}</p>
          ) : queued === "hd" ? (
            <p role="status" className="text-sm text-live">{t("edit.hdQueued")}</p>
          ) : (
            <button type="button" className={btn} onClick={() => void remakeHd()}>
              {t("edit.hdRemake")}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{t(error)}</p>}
    </section>
  );
}

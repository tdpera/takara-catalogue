"use client";
/**
 * On a Digital tray: "Close-ups & zoom" opens one piece full screen, with its close-ups (clasp,
 * back, hallmark), the sharper 360° to zoom into, and the 3D model when the shop shows one.
 * The 360°'s frames are signed only when opened (/api/public/share-hd).
 */
import { useCallback, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { PieceMedia } from "@/components/piece/PieceMedia";
import type { GalleryPhoto } from "@/components/PhotoGallery";
import { Watermark } from "./chooser";

export function TrayDetails({
  token,
  pieceId,
  name,
  shop,
  photos,
  spin,
  hdFrames,
  model,
}: {
  token: string;
  pieceId: string;
  name: string;
  shop: string;
  photos: GalleryPhoto[];
  spin: { src: string; frames: number; cols: number } | null;
  hdFrames: number | null;
  model: { url: string } | null;
}) {
  const { t } = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const loadUrls = useCallback(async () => {
    const r = await fetch("/api/public/share-hd", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, pieceId }) });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; urls?: string[] } | null;
    return j?.ok && j.urls ? j.urls : null;
  }, [token, pieceId]);

  const extras = photos.length - 1;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="caps inline-flex min-h-11 items-center text-[11px] font-semibold text-ink underline decoration-gold underline-offset-4"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        {extras > 0 ? t("pub.details", { count: extras }) : t("pub.zoom")}
      </button>
      <dialog
        ref={dialog}
        aria-label={name}
        onClose={() => setOpen(false)}
        className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-paper p-0 text-ink backdrop:bg-black/70 md:m-auto md:h-auto md:max-h-[92dvh] md:max-w-xl md:rounded-[2px]"
      >
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
          <h2 className="me-auto min-w-0 truncate font-display text-xl">{name}</h2>
          <button type="button" className="caps min-h-11 text-[11px] font-semibold" onClick={() => dialog.current?.close()}>
            {t("pub.close")}
          </button>
        </div>
        <div data-protect className="px-4 pt-4 pb-8 select-none [-webkit-touch-callout:none]">
          {open && (
            <PieceMedia
              name={name}
              photos={photos}
              spin={spin}
              hd={hdFrames ? { frames: hdFrames, loadUrls } : null}
              model={model}
              overlay={<Watermark text={shop} />}
            />
          )}
        </div>
      </dialog>
    </>
  );
}

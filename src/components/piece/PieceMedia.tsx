"use client";
import { useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useT } from "@/i18n/client";
import type { Spin } from "@/lib/catalogue";
import { SpinViewer } from "@/components/SpinViewer";
import { SpinHd } from "@/components/SpinHd";
import { PhotoGallery, type GalleryPhoto } from "@/components/PhotoGallery";
import { IconTurn } from "@/components/icons";
import { morphPending, vtReady } from "@/lib/view-transition";

// three.js and the splat renderer load only when someone opens the 3D tab.
const ModelViewer = dynamic(() => import("@/components/ModelViewer").then((m) => m.ModelViewer), { ssr: false });

export type MediaHd = { frames: number; urls?: string[]; loadUrls?: () => Promise<string[] | null> };
type Tab = "spin" | "photo" | "model";

/**
 * The piece's media as tabs: the 360° (the sharper HD one when there is one, with zoom), the
 * photos with close-ups (swipe, pinch to zoom), and the 3D model when the shop shows one.
 */
export function PieceMedia({
  name,
  photos,
  spin,
  hd = null,
  model = null,
  overlay,
}: {
  name: string;
  photos: GalleryPhoto[];
  spin: Spin | null;
  hd?: MediaHd | null;
  model?: { url: string } | null;
  overlay?: React.ReactNode;
}) {
  const { t } = useT();
  const list = [...(spin || hd ? ["spin"] : []), ...(photos.length ? ["photo"] : []), ...(model ? ["model"] : [])] as Tab[];
  const [tab, setTab] = useState<Tab>(list[0] ?? "photo");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const box = useRef<HTMLDivElement>(null);
  // Arriving from the catalogue with the photo flying in: skip the curtain, the flight is the entrance.
  const [flying] = useState(morphPending);
  useLayoutEffect(() => vtReady(box.current), []);
  const poster = photos[0]?.thumb ?? null;
  const label = { spin: t("piece.spinTab"), photo: photos.length > 1 ? t("piece.photosTab", { count: photos.length }) : t("piece.photoTab"), model: t("piece.modelTab") };

  const frame = (
    <div ref={box} data-piece-media className={`${flying ? "" : "unveil"} relative -mx-4 md:mx-auto md:w-full md:max-w-[34rem]`}>
      {tab === "spin" && (spin || hd) ? (
        <div className="relative aspect-square overflow-hidden bg-tile">
          {hd ? (
            <SpinHd
              sprite={spin}
              frames={hd.frames}
              urls={hd.urls}
              loadUrls={hd.loadUrls}
              poster={poster}
              label={t("piece.spinLabel", { name })}
              frameText={(n, total) => t("piece.frame", { n, total })}
              zoomInText={t("gallery.zoomIn")}
              zoomOutText={t("gallery.zoomOut")}
            />
          ) : (
            <>
              {poster && (
                // Shown until the sprite has loaded.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={poster} alt="" className="absolute inset-0 size-full object-cover" />
              )}
              <SpinViewer mode="full" src={spin!.src} frames={spin!.frames} cols={spin!.cols} label={t("piece.spinLabel", { name })} frameText={(n, total) => t("piece.frame", { n, total })} />
            </>
          )}
          {overlay}
          <span aria-hidden="true" className="caps pointer-events-none absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-[2px] bg-paper/90 px-2.5 py-1.5 text-[10px] font-semibold text-ink backdrop-blur-sm">
            <IconTurn size={14} /> {hd ? t("piece.dragZoomHint") : t("piece.dragHint")}
          </span>
        </div>
      ) : tab === "model" && model ? (
        <div className="relative aspect-square overflow-hidden">
          <ModelViewer url={model.url} label={t("piece.modelLabel", { name })} loadingText={t("piece.modelLoading")} failText={t("piece.modelFailed")} />
          <span aria-hidden="true" className="caps pointer-events-none absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-[2px] bg-paper/90 px-2.5 py-1.5 text-[10px] font-semibold text-ink">
            {t("piece.modelHint")}
          </span>
        </div>
      ) : photos.length ? (
        <PhotoGallery photos={photos} name={name} overlay={overlay} priority />
      ) : (
        <p className="flex aspect-square items-center justify-center bg-tile p-4 text-center text-muted">{t("piece.noMedia")}</p>
      )}
    </div>
  );

  if (list.length <= 1) return frame;
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label={t("piece.mediaTabs")} className="mx-auto flex w-fit gap-7">
        {list.map((k, i) => (
          <button
            key={k}
            ref={(b) => {
              tabs.current[i] = b;
            }}
            role="tab"
            id={`media-tab-${k}`}
            aria-selected={tab === k}
            aria-controls="media-panel"
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              const next = (i + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length;
              setTab(list[next]);
              tabs.current[next]?.focus();
              e.preventDefault();
            }}
            className={`tab-line caps min-h-10 text-[12px] font-semibold transition-colors duration-200 ${tab === k ? "text-ink" : "text-muted hover:text-ink"}`}
          >
            {label[k]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="media-panel" aria-labelledby={`media-tab-${tab}`}>
        {frame}
      </div>
    </div>
  );
}

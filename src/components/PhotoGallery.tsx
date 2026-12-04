"use client";
/**
 * The main photo and its close-ups (clasp, back, hallmark, stones): swipe or use the thumbnails,
 * pinch or double-tap to zoom in on a clasp or a stamp. Real photos only, shown as taken (or on
 * white, made from the same pixels: see lib/white/composite.ts).
 *
 * Staff can flip a photo between its white version and the original with the scale
 * (`original` set); customers only ever get one version.
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { useZoomPan } from "./useZoomPan";

export type GalleryPhoto = {
  key: string;
  src: string;
  thumb: string | null;
  part: string;
  /** Staff only: the original photo, when `src` is its white version. */
  original?: { src: string; thumb: string | null } | null;
};

const SWIPE_PX = 50;

export function PhotoGallery({
  photos,
  name,
  overlay,
  priority = false,
}: {
  photos: GalleryPhoto[];
  name: string;
  /** Drawn over each photo (e.g. the shop's name on a customer's tray). */
  overlay?: React.ReactNode;
  priority?: boolean;
}) {
  const { t } = useT();
  const [i, setI] = useState(0);
  const [showOriginal, setShowOriginal] = useState(false);
  const zoom = useZoomPan();
  const swipe = useRef<{ x: number; y: number; dx: number; id: number } | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const thumbs = useRef<(HTMLButtonElement | null)[]>([]);
  const n = photos.length;
  const cur = photos[Math.min(i, n - 1)];
  const partLabel = (p: string) => t(`gallery.part_${p}` as MessageKey);

  // A new photo starts unzoomed.
  useEffect(() => zoom.reset(), [i, showOriginal]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cur) return null;
  const src = showOriginal && cur.original ? cur.original.src : cur.src;
  const go = (k: number) => setI(((k % n) + n) % n);

  const swipeHandlers = {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerDown(e);
      if (n > 1 && !zoom.zoomedRef.current && e.isPrimary) swipe.current = { x: e.clientX, y: e.clientY, dx: 0, id: e.pointerId };
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerMove(e);
      const s = swipe.current;
      if (!s || s.id !== e.pointerId) return;
      if (zoom.zoomedRef.current || zoom.multiTouch()) {
        swipe.current = null;
        if (track.current) track.current.style.transform = "";
        return;
      }
      s.dx = e.clientX - s.x;
      if (Math.abs(s.dx) > 8 && track.current) track.current.style.transform = `translateX(${s.dx}px)`;
    },
    onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerUp(e);
      const s = swipe.current;
      swipe.current = null;
      if (track.current) track.current.style.transform = "";
      if (!s || s.id !== e.pointerId) return;
      // Right-to-left pages turn the other way.
      const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
      if (s.dx <= -SWIPE_PX) go(i + (rtl ? -1 : 1));
      else if (s.dx >= SWIPE_PX) go(i + (rtl ? 1 : -1));
    },
    onPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerCancel(e);
      swipe.current = null;
      if (track.current) track.current.style.transform = "";
    },
  };

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
      go(i + ((e.key === "ArrowRight") !== rtl ? 1 : -1));
    } else if (e.key === "+" || e.key === "=") zoom.zoomIn();
    else if (e.key === "-" || e.key === "Escape") zoom.reset();
    else return;
    e.preventDefault();
  }

  return (
    <div className="space-y-2" role="group" aria-roledescription={t("gallery.roledesc")} aria-label={t("gallery.label", { name })}>
      <div
        ref={zoom.viewport}
        tabIndex={0}
        aria-label={`${t("gallery.photoN", { n: i + 1, total: n })}: ${partLabel(cur.part)}. ${t("gallery.zoomHint")}`}
        onKeyDown={onKeyDown}
        className="relative aspect-square cursor-zoom-in overflow-hidden bg-tile select-none data-[zoomed]:cursor-grab"
        data-zoomed={zoom.zoomed || undefined}
        style={{ touchAction: zoom.touchAction }}
        {...swipeHandlers}
        onDoubleClick={zoom.handlers.onDoubleClick}
      >
        <div ref={track} className="size-full transition-transform duration-150 motion-reduce:transition-none">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={(el) => {
              zoom.target.current = el;
            }}
            key={src}
            src={src}
            alt={cur.part === "main" ? t("piece.photoAlt", { name }) : `${name}: ${partLabel(cur.part)}`}
            width={1600}
            height={1600}
            draggable={false}
            fetchPriority={priority && i === 0 ? "high" : undefined}
            className="size-full object-contain will-change-transform"
          />
        </div>
        {overlay}
        {n > 1 && (
          <span aria-hidden="true" className="caps pointer-events-none absolute top-3 start-3 rounded-[2px] bg-paper/90 px-2 py-1 text-[10px] font-semibold text-ink">
            {partLabel(cur.part)} · <span dir="ltr">{i + 1}/{n}</span>
          </span>
        )}
        <button
          type="button"
          onClick={() => zoom.toggle()}
          onPointerDown={(e) => e.stopPropagation()}
          aria-label={zoom.zoomed ? t("gallery.zoomOut") : t("gallery.zoomIn")}
          aria-pressed={zoom.zoomed}
          className="absolute end-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-paper/90 text-ink shadow-card"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m20 20-4.2-4.2M8 11h6" />
            {!zoom.zoomed && <path d="M11 8v6" />}
          </svg>
        </button>
        {cur.original && (
          <button
            type="button"
            onClick={() => setShowOriginal((o) => !o)}
            onPointerDown={(e) => e.stopPropagation()}
            aria-pressed={showOriginal}
            className="caps absolute bottom-3 start-3 min-h-9 rounded-[2px] bg-paper/90 px-2.5 text-[10px] font-semibold text-ink shadow-card"
          >
            {showOriginal ? t("gallery.showWhite") : t("gallery.showOriginal")}
          </button>
        )}
      </div>

      {n > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((p, k) => (
            <li key={p.key} className="shrink-0">
              <button
                ref={(b) => {
                  thumbs.current[k] = b;
                }}
                type="button"
                onClick={() => setI(k)}
                aria-current={k === i ? "true" : undefined}
                aria-label={`${t("gallery.photoN", { n: k + 1, total: n })}: ${partLabel(p.part)}`}
                className={`relative block size-16 overflow-hidden rounded-[2px] bg-tile ring-offset-2 ring-offset-paper ${k === i ? "ring-2 ring-ink" : "ring-1 ring-line"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={(showOriginal && p.original?.thumb) || p.thumb || p.src} alt="" loading="lazy" className="size-full object-cover" />
                {p.part !== "main" && (
                  <span aria-hidden="true" className="caps absolute inset-x-0 bottom-0 truncate bg-ink/70 px-0.5 text-[9px] text-paper">{partLabel(p.part)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

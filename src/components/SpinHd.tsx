"use client";
/**
 * The sharper 360°: 72 frames at up to 1080 px (3 for each of the 24 in the sprite), with pinch
 * and double-tap zoom.
 *
 * - The 24-frame sprite shows at once; HD frames replace it as they arrive, every third frame
 *   first (a full turn early), then the ones in between.
 * - Drag sideways to turn (vertical drags still scroll the page). While zoomed, dragging pans
 *   instead and turning stops, so a clasp can be studied.
 * - A keyboard slider (arrows, Home/End, PageUp/PageDown); +/- zoom, Esc goes back to 1×.
 * - Turns by itself only on screen, never with reduced motion, and stops once touched.
 * - The frame URLs can come later (`loadUrls`): a customer's tray signs them only when opened.
 */
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./SpinViewer";
import { useZoomPan } from "./useZoomPan";

type Sprite = { src: string; frames: number; cols: number };

export function SpinHd({
  sprite,
  frames,
  urls,
  loadUrls,
  label,
  frameText,
  zoomInText,
  zoomOutText,
  poster,
}: {
  sprite: Sprite | null;
  frames: number;
  urls?: string[];
  loadUrls?: () => Promise<string[] | null>;
  label: string;
  frameText: (n: number, total: number) => string;
  zoomInText: string;
  zoomOutText: string;
  poster?: string | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const spriteEl = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const loaded = useRef<boolean[]>([]);
  const list = useRef<string[] | null>(urls ?? null);
  const stopped = useRef(false);
  const drag = useRef<{ x: number; start: number; moved: boolean; id: number } | null>(null);
  const [spriteReady, setSpriteReady] = useState(false);
  const zoom = useZoomPan({ onZoomChange: (z) => z && (stopped.current = true) });
  const rows = sprite ? Math.ceil(sprite.frames / sprite.cols) : 1;
  const ratio = sprite ? frames / sprite.frames : 3;

  function show(i: number) {
    const f = ((i % frames) + frames) % frames;
    frame.current = f;
    // The nearest HD frame that has arrived (the third-frames come first), else the sprite.
    const near = [f, f - (f % 3)].find((k) => loaded.current[k]);
    const el = img.current;
    if (el && near !== undefined && list.current) {
      const u = list.current[near];
      if (el.getAttribute("src") !== u) el.setAttribute("src", u);
      el.style.visibility = "visible";
    } else if (el) el.style.visibility = "hidden";
    if (sprite && spriteEl.current) {
      const s = Math.floor(f / ratio) % sprite.frames;
      const x = sprite.cols > 1 ? (s % sprite.cols) * (100 / (sprite.cols - 1)) : 0;
      const y = rows > 1 ? Math.floor(s / sprite.cols) * (100 / (rows - 1)) : 0;
      spriteEl.current.style.backgroundPosition = `${x}% ${y}%`;
    }
    const node = zoom.viewport.current;
    if (node) {
      node.setAttribute("aria-valuenow", String(f + 1));
      node.setAttribute("aria-valuetext", frameText(f + 1, frames));
    }
  }

  // The sprite first (light), then the HD frames once the viewer is near the screen.
  useEffect(() => {
    let cancelled = false;
    const node = box.current;
    const start = async () => {
      if (sprite) {
        const s = new Image();
        s.decoding = "async";
        s.onload = () => !cancelled && setSpriteReady(true);
        s.src = sprite.src;
      }
      const u = list.current ?? (loadUrls ? await loadUrls().catch(() => null) : null);
      if (cancelled || !u || u.length < frames) return;
      list.current = u;
      const order = [...Array.from({ length: Math.ceil(frames / 3) }, (_, k) => k * 3), ...Array.from({ length: frames }, (_, k) => k).filter((k) => k % 3)];
      // Four downloads at a time.
      let next = 0;
      const pump = async () => {
        while (!cancelled && next < order.length) {
          const k = order[next++];
          await new Promise<void>((res) => {
            const im = new Image();
            im.decoding = "async";
            im.onload = () => {
              loaded.current[k] = true;
              if (k === frame.current || k === frame.current - (frame.current % 3)) show(frame.current);
              res();
            };
            im.onerror = () => res();
            im.src = u[k];
          });
        }
      };
      await Promise.all([pump(), pump(), pump(), pump()]);
    };
    if (!node || typeof IntersectionObserver === "undefined") {
      void start();
      return () => void (cancelled = true);
    }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        void start();
      }
    }, { rootMargin: "200px" });
    io.observe(node);
    return () => {
      cancelled = true;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, sprite?.src]);

  // Turning by itself: one full turn in about 3 seconds.
  useEffect(() => {
    show(0);
    if (prefersReducedMotion()) return;
    let visible = false;
    const io = new IntersectionObserver((es) => (visible = es[0]?.isIntersecting ?? false), { threshold: 0.1 });
    if (box.current) io.observe(box.current);
    const id = setInterval(() => {
      if (visible && !stopped.current && !drag.current && document.visibilityState === "visible") show(frame.current + 1);
    }, 3000 / frames);
    return () => {
      clearInterval(id);
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames]);

  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerDown(e);
      if (e.button === 0 && e.isPrimary && !zoom.zoomedRef.current) drag.current = { x: e.clientX, start: frame.current, moved: false, id: e.pointerId };
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerMove(e);
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      if (zoom.zoomedRef.current || zoom.multiTouch()) {
        drag.current = null;
        return;
      }
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) > 6) {
        d.moved = true;
        stopped.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
      }
      if (!d.moved) return;
      const per = (e.currentTarget.getBoundingClientRect().width * 1.4) / frames;
      show(d.start - Math.round(dx / per));
    },
    onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerUp(e);
      if (drag.current?.id === e.pointerId) drag.current = null;
    },
    onPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
      zoom.handlers.onPointerCancel(e);
      drag.current = null;
    },
  };

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 9, PageDown: -9 };
    if (e.key in step) show(frame.current + step[e.key]);
    else if (e.key === "Home") show(0);
    else if (e.key === "End") show(frames - 1);
    else if (e.key === "+" || e.key === "=") zoom.zoomIn();
    else if (e.key === "-" || e.key === "Escape") zoom.reset();
    else return;
    stopped.current = true;
    e.preventDefault();
  }

  return (
    <div ref={box} className="absolute inset-0">
      {poster && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" className="absolute inset-0 size-full object-cover" />
      )}
      <div
        ref={zoom.viewport}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={frames}
        aria-valuenow={1}
        aria-valuetext={frameText(1, frames)}
        onKeyDown={onKeyDown}
        className="absolute inset-0 cursor-grab overflow-hidden select-none active:cursor-grabbing"
        style={{ touchAction: zoom.touchAction }}
        {...handlers}
        onDoubleClick={zoom.handlers.onDoubleClick}
      >
        <div
          ref={(el) => {
            zoom.target.current = el;
          }}
          className="absolute inset-0 will-change-transform"
        >
          {sprite && (
            <div
              ref={spriteEl}
              aria-hidden="true"
              className={`absolute inset-0 transition-opacity duration-200 motion-reduce:transition-none ${spriteReady ? "opacity-100" : "opacity-0"}`}
              style={{
                backgroundImage: spriteReady ? `url("${sprite.src}")` : undefined,
                backgroundSize: `${sprite.cols * 100}% ${rows * 100}%`,
                backgroundRepeat: "no-repeat",
              }}
            />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={img} alt="" draggable={false} className="absolute inset-0 size-full object-contain" style={{ visibility: "hidden" }} />
        </div>
      </div>
      <button
        type="button"
        onClick={() => zoom.toggle()}
        aria-label={zoom.zoomed ? zoomOutText : zoomInText}
        aria-pressed={zoom.zoomed}
        className="absolute end-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-paper/90 text-ink shadow-card"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-4.2-4.2M8 11h6" />
          {!zoom.zoomed && <path d="M11 8v6" />}
        </svg>
      </button>
    </div>
  );
}

"use client";
/**
 * Pinch, double-tap and wheel zoom with panning, for a photo or a 360° frame.
 *
 * - Two fingers pinch (from 1× up to `max`); a double tap or double click zooms to 2.5× at that
 *   point, and again goes back to 1×. Ctrl/⌘ + wheel or a trackpad pinch zooms on desktops.
 * - While zoomed, one finger (or the mouse) pans, and the parent's swipe or turn is paused
 *   (it checks `zoomedRef`); at 1× single-finger drags are left to the parent.
 * - The image is moved with a CSS transform only, so it never re-renders React while you move.
 */
import { useCallback, useEffect, useRef, useState } from "react";

type Pt = { x: number; y: number };
const TAP_MS = 300;
const TAP_PX = 30;

export function useZoomPan({ max = 5, onZoomChange }: { max?: number; onZoomChange?: (zoomed: boolean) => void } = {}) {
  const viewport = useRef<HTMLDivElement | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const st = useRef({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; s: number; mid: Pt; x: number; y: number } | null>(null);
  const pan = useRef<{ start: Pt; x: number; y: number } | null>(null);
  const lastTap = useRef<{ t: number; p: Pt } | null>(null);
  const zoomedRef = useRef(false);
  const [zoomed, setZoomed] = useState(false);
  const onChange = useRef(onZoomChange);
  onChange.current = onZoomChange;

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = viewport.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const apply = useCallback(() => {
    const v = viewport.current, t = target.current;
    if (!v || !t) return;
    const w = v.clientWidth, h = v.clientHeight;
    const s = st.current;
    s.s = Math.min(max, Math.max(1, s.s));
    // Keep the image covering the frame: no panning past its edges.
    s.x = Math.min(0, Math.max(w - w * s.s, s.x));
    s.y = Math.min(0, Math.max(h - h * s.s, s.y));
    if (s.s === 1) s.x = s.y = 0;
    t.style.transformOrigin = "0 0";
    t.style.transform = s.s === 1 ? "" : `translate3d(${s.x}px, ${s.y}px, 0) scale(${s.s})`;
    const z = s.s > 1.01;
    if (z !== zoomedRef.current) {
      zoomedRef.current = z;
      setZoomed(z);
      onChange.current?.(z);
    }
  }, [max]);

  const zoomTo = useCallback(
    (s2: number, at?: Pt) => {
      const v = viewport.current;
      if (!v) return;
      const p = at ?? { x: v.clientWidth / 2, y: v.clientHeight / 2 };
      const s = st.current;
      const k = Math.min(max, Math.max(1, s2)) / s.s;
      s.x = p.x - (p.x - s.x) * k;
      s.y = p.y - (p.y - s.y) * k;
      s.s *= k;
      apply();
    },
    [apply, max],
  );

  const reset = useCallback(() => {
    st.current = { s: 1, x: 0, y: 0 };
    apply();
  }, [apply]);

  const toggle = useCallback((at?: Pt) => (zoomedRef.current ? reset() : zoomTo(2.5, at)), [reset, zoomTo]);

  // Wheel needs a non-passive listener to stop the page zooming.
  useEffect(() => {
    const v = viewport.current;
    if (!v) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) && !zoomedRef.current) return;
      e.preventDefault();
      zoomTo(st.current.s * Math.exp(-e.deltaY * 0.01), local(e));
    };
    v.addEventListener("wheel", onWheel, { passive: false });
    return () => v.removeEventListener("wheel", onWheel);
  }, [zoomTo]);

  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      pointers.current.set(e.pointerId, local(e));
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: st.current.s, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, x: st.current.x, y: st.current.y };
        pan.current = null;
        for (const id of pointers.current.keys()) {
          try {
            e.currentTarget.setPointerCapture(id);
          } catch {}
        }
      } else if (pointers.current.size === 1 && zoomedRef.current) {
        pan.current = { start: local(e), x: st.current.x, y: st.current.y };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
      }
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      if (!pointers.current.has(e.pointerId)) return;
      pointers.current.set(e.pointerId, local(e));
      const p = pinch.current;
      if (p && pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const s2 = Math.min(max, Math.max(1, (p.s * d) / p.d));
        // The point under the fingers stays under the fingers.
        st.current.s = s2;
        st.current.x = mid.x - ((p.mid.x - p.x) * s2) / p.s;
        st.current.y = mid.y - ((p.mid.y - p.y) * s2) / p.s;
        apply();
      } else if (pan.current) {
        const q = local(e);
        st.current.x = pan.current.x + (q.x - pan.current.start.x);
        st.current.y = pan.current.y + (q.y - pan.current.start.y);
        apply();
      }
    },
    onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
      const wasPinch = !!pinch.current;
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinch.current = null;
      if (pointers.current.size === 0) pan.current = null;
      if (e.pointerType !== "mouse" && !wasPinch && pointers.current.size === 0) {
        const p = local(e), now = performance.now(), l = lastTap.current;
        if (l && now - l.t < TAP_MS && Math.hypot(p.x - l.p.x, p.y - l.p.y) < TAP_PX) {
          lastTap.current = null;
          toggle(p);
        } else lastTap.current = { t: now, p };
      }
    },
    onPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
      pointers.current.delete(e.pointerId);
      pinch.current = null;
      pan.current = null;
    },
    onDoubleClick(e: React.MouseEvent<HTMLDivElement>) {
      toggle(local(e));
    },
  };

  return {
    viewport,
    target,
    zoomed,
    zoomedRef,
    /** Two or more fingers down: a pinch, which the parent shouldn't treat as a swipe. */
    multiTouch: () => pointers.current.size > 1,
    handlers,
    zoomIn: () => zoomTo(2.5),
    reset,
    toggle,
    /** touch-action for the viewport: the page still scrolls vertically at 1×. */
    touchAction: zoomed ? "none" : "pan-y",
  };
}

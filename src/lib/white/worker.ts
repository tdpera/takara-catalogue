"use client";
/**
 * Keeps the shop's white-background queue moving while the app is open: after an upload, and
 * once when the app starts. Each call to /api/media/white works for up to ~40 s; it's called
 * again while jobs remain. Any staff member's open app can do the work (the database hands each
 * job to one of them).
 */
let shop: string | null = null;
let running = false;
let again = false;
let off = false; // no service switched on: stop until the app is reloaded
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let remaining = 0;
const listeners = new Set<(remaining: number) => void>();

export function subscribeWhite(fn: (remaining: number) => void) {
  listeners.add(fn);
  fn(remaining);
  return () => void listeners.delete(fn);
}

export function kickWhite(shopId: string) {
  if (shop !== shopId) {
    shop = shopId;
    off = false;
  }
  if (off) return;
  if (running) {
    again = true;
    return;
  }
  void run();
}

async function run() {
  running = true;
  clearTimeout(timer);
  try {
    do {
      again = false;
      if (!shop || !navigator.onLine) break;
      let res: Response;
      try {
        res = await fetch("/api/media/white", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ shopId: shop }),
          credentials: "same-origin",
        });
      } catch {
        res = new Response(null, { status: 599 });
      }
      if (!res.ok) {
        failures++;
        // Back off: 20 s, 40 s ... up to 5 minutes.
        const s = shop;
        timer = setTimeout(() => s && kickWhite(s), Math.min(300_000, 20_000 * 2 ** (failures - 1)));
        break;
      }
      failures = 0;
      const data = (await res.json()) as { configured: boolean; remaining: number; processed: number };
      remaining = data.remaining;
      listeners.forEach((l) => l(remaining));
      if (!data.configured) {
        off = true;
        break;
      }
      if (remaining > 0 && data.processed > 0) again = true;
      else if (remaining > 0) {
        // Another phone is on them (or they're waiting to be retried): look again in 30 s.
        const s = shop;
        timer = setTimeout(() => s && kickWhite(s), 30_000);
      }
    } while (again);
  } finally {
    running = false;
  }
}

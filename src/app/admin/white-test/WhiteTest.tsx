"use client";
/**
 * Comparing the two white-background services on Takara's own photos: each photo goes through
 * both, shown side by side with the original. Tap a result to zoom in (pinch, double-tap or the
 * button) and check fine chain links, filigree gaps and the clasp. "On dark" shows the same
 * cut-out on dark grey, where a trimmed link or a leftover bit of the scale is easy to see.
 * Nothing is stored.
 */
import { useState } from "react";
import { useT } from "@/i18n/client";
import { compressPhoto } from "@/lib/capture/images";
import { useZoomPan } from "@/components/useZoomPan";
import { btn } from "@/components/ui";

type Provider = "birefnet" | "photoroom";
type Result = { state: "working" } | { state: "ok"; white: string; dark: string; ms: number; costUsd: number } | { state: "error"; error: string };
type Row = { id: string; original: string; results: Partial<Record<Provider, Result>> };

const MAX_PHOTOS = 10;
const usd = (n: number) => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
const PROVIDER_NAMES: Record<Provider, string> = { birefnet: "BiRefNet", photoroom: "Photoroom" };

function Zoomable({ src, label }: { src: string; label: string }) {
  const { t } = useT();
  const zoom = useZoomPan({ max: 8 });
  return (
    <div
      ref={zoom.viewport}
      tabIndex={0}
      aria-label={label}
      className="relative aspect-square overflow-hidden rounded-[2px] ring-1 ring-line select-none"
      style={{ touchAction: zoom.touchAction }}
      {...zoom.handlers}
      onKeyDown={(e) => {
        if (e.key === "+" || e.key === "=") zoom.zoomIn();
        else if (e.key === "-" || e.key === "Escape") zoom.reset();
        else return;
        e.preventDefault();
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={(el) => {
          zoom.target.current = el;
        }}
        src={src}
        alt=""
        draggable={false}
        className="size-full object-contain will-change-transform"
      />
      <button
        type="button"
        onClick={() => zoom.toggle()}
        onPointerDown={(e) => e.stopPropagation()}
        aria-pressed={zoom.zoomed}
        className="caps absolute end-2 top-2 min-h-9 rounded-[2px] bg-paper/90 px-2.5 text-[10px] font-semibold text-ink shadow-card"
      >
        {zoom.zoomed ? t("gallery.zoomOut") : t("gallery.zoomIn")}
      </button>
    </div>
  );
}

export function WhiteTest({ providers }: { providers: Provider[] }) {
  const { t } = useT();
  const [rows, setRows] = useState<Row[]>([]);
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState(false);

  const setResult = (id: string, p: Provider, r: Result) =>
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, results: { ...row.results, [p]: r } } : row)));

  async function run(id: string, image: Blob, p: Provider) {
    setResult(id, p, { state: "working" });
    const body = new FormData();
    body.set("provider", p);
    body.set("image", image, "test.jpg");
    try {
      const r = await fetch("/api/admin/white-test", { method: "POST", body });
      const j = (await r.json().catch(() => null)) as ({ ok: true; white: string; dark: string; ms: number; costUsd: number } | { ok: false; error: string }) | null;
      setResult(id, p, j?.ok ? { state: "ok", white: j.white, dark: j.dark, ms: j.ms, costUsd: j.costUsd } : { state: "error", error: j && !j.ok ? j.error : "busy" });
    } catch {
      setResult(id, p, { state: "error", error: "busy" });
    }
  }

  async function add(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    const list = Array.from(files).slice(0, Math.max(0, MAX_PHOTOS - rows.length));
    for (const f of list) {
      try {
        const c = await compressPhoto(f);
        const id = crypto.randomUUID();
        setRows((prev) => [...prev, { id, original: URL.createObjectURL(c.full), results: {} }]);
        // One photo at a time, both services at once: easy on the services' rate limits.
        await Promise.all(providers.map((p) => run(id, c.full, p)));
      } catch {
        // An unreadable file is skipped.
      }
    }
    setBusy(false);
  }

  const errorText = (e: string) => (e === "no_key" ? t("whiteTest.noKey") : e === "refused" ? t("whiteTest.refused") : e === "bad_image" ? t("whiteTest.badImage") : t("common.error"));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <label className={btn + " cursor-pointer focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[var(--focus)]" + (busy || rows.length >= MAX_PHOTOS ? " pointer-events-none opacity-50" : "")}>
          {t("whiteTest.add", { max: MAX_PHOTOS })}
          <input type="file" accept="image/*" multiple className="sr-only" disabled={busy || rows.length >= MAX_PHOTOS} onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} className="size-5 accent-[var(--ink)]" />
          {t("whiteTest.onDark")}
        </label>
        {busy && <span role="status" className="text-sm text-muted">{t("whiteTest.working")}</span>}
      </div>

      {rows.length === 0 ? (
        <p className="text-muted">{t("whiteTest.empty")}</p>
      ) : (
        <ol className="space-y-8">
          {rows.map((row, i) => (
            <li key={row.id} className="space-y-2">
              <h3 className="font-semibold">{t("whiteTest.photoN", { n: i + 1 })}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <figure className="space-y-1">
                  <Zoomable src={row.original} label={t("whiteTest.original")} />
                  <figcaption className="text-sm text-muted">{t("whiteTest.original")}</figcaption>
                </figure>
                {providers.map((p) => {
                  const r = row.results[p];
                  return (
                    <figure key={p} className="space-y-1">
                      {r?.state === "ok" ? (
                        <Zoomable src={dark ? r.dark : r.white} label={PROVIDER_NAMES[p]} />
                      ) : (
                        <div className="flex aspect-square items-center justify-center rounded-[2px] bg-tile p-4 text-center text-sm text-muted ring-1 ring-line">
                          {r?.state === "error" ? <span className="text-danger">{errorText(r.error)}</span> : t("whiteTest.working")}
                        </div>
                      )}
                      <figcaption className="text-sm">
                        <span className="font-semibold">{PROVIDER_NAMES[p]}</span>
                        {r?.state === "ok" && (
                          <span dir="ltr" className="num text-muted"> · {(r.ms / 1000).toFixed(1)} s · {usd(r.costUsd)}</span>
                        )}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

"use client";
/**
 * Close-up photos of a piece: the clasp, the back, the hallmark, the stones. They are real photos
 * (nothing is drawn or invented), shown to customers in the gallery beside the main photo.
 *
 * When online, AI checks each one shows its part sharply (`checkCloseUp`): a hint only, it never
 * stops saving. When the main photo's AI fill says the clasp is hidden on a piece that has one,
 * the form asks for a clasp close-up (`claspPrompt`).
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { compressPhoto } from "@/lib/capture/images";
import { requestCloseUpCheck } from "@/lib/ai/client";
import { CLOSEUP_PARTS, MAX_CLOSEUPS, type CloseUpPart } from "@/lib/ai/shared";
import { btn } from "@/components/ui";
import { IconCamera } from "@/components/icons";

export type CloseUp = {
  id: string;
  part: CloseUpPart;
  full: Blob;
  thumb: Blob;
  url: string;
  check: "idle" | "working" | "ok" | "unclear" | "blurry";
};

export function CloseUps({
  shopId,
  pieceId,
  items,
  onChange,
  check,
  claspPrompt = false,
  existing = 0,
}: {
  shopId: string;
  /** For the AI check's log. Null until there's a main photo. */
  pieceId: string | null;
  items: CloseUp[];
  onChange: (fn: (prev: CloseUp[]) => CloseUp[]) => void;
  /** Run the AI check on new close-ups (the AI switch is on). */
  check: boolean;
  claspPrompt?: boolean;
  /** Close-ups the piece already has (edit page), counted towards the limit. */
  existing?: number;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const aborts = useRef(new Map<string, AbortController>());
  const room = MAX_CLOSEUPS - existing - items.length;
  const partLabel = (p: string) => t(`gallery.part_${p}` as MessageKey);

  // Stop any checks still running when the form goes away.
  useEffect(() => {
    const map = aborts.current;
    return () => map.forEach((c) => c.abort());
  }, []);

  async function add(file: File | undefined, part: CloseUpPart) {
    if (!file || room <= 0) return;
    setFailed(false);
    setBusy(true);
    let item: CloseUp;
    try {
      const c = await compressPhoto(file);
      item = { id: crypto.randomUUID(), part, full: c.full, thumb: c.thumb, url: URL.createObjectURL(c.thumb), check: check && pieceId ? "working" : "idle" };
    } catch {
      setFailed(true);
      return;
    } finally {
      setBusy(false);
    }
    onChange((prev) => [...prev, item]);
    if (!check || !pieceId) return;
    const ctrl = new AbortController();
    aborts.current.set(item.id, ctrl);
    const r = await requestCloseUpCheck(item.full, shopId, pieceId, part, ctrl.signal);
    aborts.current.delete(item.id);
    if (ctrl.signal.aborted) return;
    const next: CloseUp["check"] = !r.ok ? "idle" : !r.showsPart ? "unclear" : !r.sharp ? "blurry" : "ok";
    onChange((prev) => prev.map((x) => (x.id === item.id ? { ...x, check: next } : x)));
  }

  function remove(id: string) {
    aborts.current.get(id)?.abort();
    onChange((prev) => {
      const gone = prev.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((x) => x.id !== id);
    });
  }

  const checkText = (c: CloseUp) =>
    c.check === "working" ? t("closeup.checking")
    : c.check === "ok" ? t("closeup.ok", { part: partLabel(c.part) })
    : c.check === "unclear" ? t("closeup.unclear", { part: partLabel(c.part) })
    : c.check === "blurry" ? t("closeup.blurry")
    : null;

  const picker = (part: CloseUpPart, primary = false) => (
    <label
      key={part}
      className={
        (primary ? btn + " w-full" : "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-medium hover:border-ink") +
        " cursor-pointer focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[var(--focus)]" +
        (busy || room <= 0 ? " pointer-events-none opacity-50" : "")
      }
    >
      {primary && <IconCamera size={18} />}
      {primary ? t("closeup.addClasp") : `+ ${partLabel(part)}`}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={busy || room <= 0}
        onChange={(e) => {
          void add(e.target.files?.[0], part);
          e.target.value = "";
        }}
      />
    </label>
  );

  const hasClasp = items.some((i) => i.part === "clasp");

  return (
    <div id="closeups" className="space-y-3">
      <div>
        <p className="font-medium">{t("closeup.title")}</p>
        <p className="text-sm text-muted">{t("closeup.hint", { max: MAX_CLOSEUPS })}</p>
      </div>

      {claspPrompt && !hasClasp && (
        <div role="status" className="space-y-2 rounded-2xl border border-warn/40 bg-warn-soft p-3 text-sm">
          <p className="font-medium">{t("closeup.claspHidden")}</p>
          {picker("clasp", true)}
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((c) => {
            const text = checkText(c);
            return (
              <li key={c.id} className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.url} alt="" className="size-14 shrink-0 rounded-[2px] bg-tile object-cover" />
                <span className="me-auto min-w-0">
                  <span className="block font-medium">{partLabel(c.part)}</span>
                  {text && (
                    <span className={`block text-sm ${c.check === "ok" ? "text-live" : c.check === "working" ? "text-muted" : "text-warn"}`} aria-live="polite">
                      {text}
                    </span>
                  )}
                </span>
                <button type="button" className={btn} onClick={() => remove(c.id)} aria-label={t("closeup.removeOne", { part: partLabel(c.part) })}>
                  {t("closeup.remove")}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {room > 0 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("closeup.addLabel")}>
          {CLOSEUP_PARTS.map((p) => picker(p))}
        </div>
      ) : (
        <p className="text-sm text-muted">{t("closeup.full", { max: MAX_CLOSEUPS })}</p>
      )}
      {busy && <p role="status" className="text-sm text-muted">{t("add.processing")}</p>}
      {failed && <p role="alert" className="text-sm text-danger">{t("add.photoFailed")}</p>}
    </div>
  );
}

"use client";
import { useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import type { Category } from "@/lib/ai/shared";
import { errorText } from "@/components/ui";
import { setSectionStaff } from "../staff-actions";

export type SectionRow = { category: Category; holder: string | null; holderName: string | null };

/**
 * One switch per category: on = this person looks after it. A category has one person, so
 * turning it on moves it from whoever has it now (named under the category).
 */
export function SectionToggles({ userId, name, rows }: { userId: string; name: string; rows: SectionRow[] }) {
  const { t } = useT();
  const [holders, setHolders] = useState<Record<string, string | null>>(() => Object.fromEntries(rows.map((r) => [r.category, r.holder])));
  const [busy, setBusy] = useState<Category | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [, start] = useTransition();

  const toggle = (r: SectionRow, on: boolean) => {
    const before = holders[r.category];
    setHolders((h) => ({ ...h, [r.category]: on ? userId : null }));
    setBusy(r.category);
    setError(null);
    start(async () => {
      const res = await setSectionStaff(r.category, on ? userId : null);
      if (!res.ok) {
        setHolders((h) => ({ ...h, [r.category]: before }));
        setError(res.error);
      }
      setBusy(null);
    });
  };

  return (
    <fieldset>
      <legend className="sr-only">{t("staff.sectionsFor", { name })}</legend>
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const holder = holders[r.category];
          const on = holder === userId;
          const other = holder && !on && holder === r.holder ? r.holderName : null;
          const hintId = `sec-${r.category}-hint`;
          return (
            <li key={r.category}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t(`categories.${r.category}`)}</span>
                  {other && <span id={hintId} className="block text-sm text-muted">{t("staff.sectionNow", { name: other })}</span>}
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={on}
                  disabled={busy !== null}
                  aria-label={t(`categories.${r.category}`)}
                  aria-describedby={other ? hintId : undefined}
                  onChange={(e) => toggle(r, e.target.checked)}
                  className="size-5 shrink-0 accent-[var(--ink)]"
                />
              </label>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className={errorText + " mt-2"}>{t(error)}</p>}
    </fieldset>
  );
}

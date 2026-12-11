"use client";
import { useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { errorText } from "@/components/ui";
import { setPieceResponsible } from "@/app/team/staff-actions";

export type StaffOption = { id: string; name: string };

/**
 * "Responsible: [Section default (Priya) ▾]" on the piece page, for owners and managers. Saves as
 * soon as it changes. The empty value means "nobody of its own": its section's person applies.
 */
export function ResponsibleSelect({ pieceId, value, options, sectionName, children }: {
  pieceId: string;
  value: string | null;
  options: StaffOption[];
  /** Who looks after the piece's category, if anyone. */
  sectionName: string | null;
  /** Shown after the select on the same row (e.g. "· Added by Ahmed"). */
  children?: React.ReactNode;
}) {
  const { t } = useT();
  const [v, setV] = useState(value ?? "");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px]">
        <label htmlFor={`resp-${pieceId}`} className="text-muted">{t("staff.responsible")}</label>
        <select
          id={`resp-${pieceId}`}
          className="min-h-11 max-w-full rounded-[2px] border border-line bg-surface ps-3 pe-2 text-[15px] text-ink hover:border-ink/30 focus:border-ink"
          value={v}
          disabled={pending}
          aria-describedby={`resp-${pieceId}-msg`}
          onChange={(e) => {
            const next = e.target.value;
            const before = v;
            setV(next);
            setSaved(false);
            setError(null);
            start(async () => {
              const r = await setPieceResponsible(pieceId, next || null);
              if (r.ok) setSaved(true);
              else {
                setV(before);
                setError(r.error);
              }
            });
          }}
        >
          <option value="">{sectionName ? t("staff.sectionDefault", { name: sectionName }) : t("staff.sectionDefaultNone")}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
        {children}
      </div>
      <p id={`resp-${pieceId}-msg`} role="status" className="text-sm text-muted">{saved ? t("staff.saved") : ""}</p>
      {error && <p role="alert" className={errorText + " mt-1"}>{t(error)}</p>}
    </div>
  );
}

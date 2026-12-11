"use client";
import { useActionState } from "react";
import { useT } from "@/i18n/client";
import { renameDemo } from "@/app/demo-actions";
import { btn, hint, input, label } from "../ui";

/** "Shop name for this pitch": the demo shop takes a retailer's name before a pitch. */
export function DemoName({ name }: { name: string }) {
  const { t } = useT();
  const [state, action, pending] = useActionState(renameDemo, null);
  return (
    <form action={action} className="space-y-2 border-t border-gold-line/60 pt-3">
      <label htmlFor="demo-name" className={label}>{t("demo.pitchName")}</label>
      <div className="flex gap-2">
        <input id="demo-name" name="name" defaultValue={name} required minLength={2} maxLength={60} autoComplete="organization" className={input + " min-w-0 flex-1"} aria-describedby="demo-name-hint" />
        <button type="submit" disabled={pending} className={btn + " shrink-0"}>{pending ? t("common.loading") : t("demo.pitchNameSave")}</button>
      </div>
      <p id="demo-name-hint" className={hint}>{t("demo.pitchNameHint")}</p>
      <p role="status" className="text-sm font-medium">{state?.ok && !pending ? t("demo.pitchNameSaved") : ""}</p>
      {state?.error && <p role="alert" className="text-sm font-medium text-danger">{t(state.error)}</p>}
    </form>
  );
}

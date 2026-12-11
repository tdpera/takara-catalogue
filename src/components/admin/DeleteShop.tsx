"use client";
import { useActionState, useId } from "react";
import { useT } from "@/i18n/client";
import { deleteShop } from "@/app/admin/actions";
import { btn, input } from "@/components/ui";

/** Delete a shop for good, after typing its exact name. */
export function DeleteShop({ id, name }: { id: string; name: string }) {
  const { t } = useT();
  const [state, action, pending] = useActionState(deleteShop, null);
  const field = useId();
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="shop" value={id} />
      <label htmlFor={field} className="block text-sm">{t("admin.deleteType", { name })}</label>
      <input id={field} name="name" autoComplete="off" required className={input + " w-full"} />
      {state?.error && <p role="alert" className="text-sm text-danger">{t(state.error)}</p>}
      <button disabled={pending} className={btn + " border-danger text-danger"}>{pending ? t("admin.deleting") : t("admin.deleteShop")}</button>
    </form>
  );
}

"use client";
/**
 * A Takara admin answers a shop. Like AdminForm (components/admin/AdminForm.tsx), it nudges itself
 * after sending until the page shows the new message, as dashboard re-renders can otherwise
 * stay pending; unlike it, the text stays in the box when sending fails, with the reason read out.
 */
import { useId, useRef, useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { sendTakaraReply } from "@/app/admin/messages/actions";
import { btnPrimary, errorText, hint, input, label } from "@/components/ui";
import { IconSend } from "@/components/icons";
import { useSettle } from "./useSettle";

export function ReplyForm({ shopId, shopName, version }: { shopId: string; shopName: string; version: string }) {
  const { t } = useT();
  const id = useId();
  const [body, setBody] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const settle = useSettle(version);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!body.trim()) {
      setSent(false);
      setError("contact.errorEmpty");
      box.current?.focus();
      return;
    }
    setError(null);
    setSent(false);
    start(async () => {
      const r = await sendTakaraReply({ shop: shopId, body });
      if (r.ok) {
        setBody("");
        setSent(true);
        // Its nudges run on timers, after this action has finished.
        settle();
      } else {
        setError(r.error);
      }
    });
  };

  return (
    <form ref={form} onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor={`${id}-body`} className={label}>{t("contact.reply", { shop: shopName })}</label>
        <textarea
          ref={box}
          id={`${id}-body`}
          name="body"
          rows={4}
          maxLength={2000}
          dir="auto"
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            if (error === "contact.errorEmpty") setError(null);
            setSent(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              form.current?.requestSubmit();
            }
          }}
          aria-describedby={`${id}-hint ${id}-error`}
          aria-invalid={error === "contact.errorEmpty" || undefined}
          className={`${input} resize-y py-3 text-start leading-relaxed`}
        />
        <p id={`${id}-hint`} className={hint}>{t("contact.replyHint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="submit" className={btnPrimary} disabled={pending}>
          <IconSend size={16} /> {pending ? t("contact.sending") : t("contact.sendReply")}
        </button>
        <p id={`${id}-error`} role="alert" className={errorText}>{error ? t(error) : ""}</p>
        <p role="status" className="text-sm text-muted">{sent ? t("contact.sent") : ""}</p>
      </div>
    </form>
  );
}

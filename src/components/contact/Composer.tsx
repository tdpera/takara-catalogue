"use client";
/**
 * Shop staff write to Takara: an optional topic (toggle chips), the message, Send. The text stays
 * in the box if sending fails (e.g. too many messages this hour), with the reason read out.
 */
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { sendSupportMessage } from "@/app/contact/actions";
import { btnPrimary, chip, chipOn, errorText, hint, input, label } from "@/components/ui";
import { IconSend } from "@/components/icons";
import { TOPIC_LABEL, TOPICS, type Topic } from "./topics";
import { useSettle } from "./useSettle";

export function Composer({ shopId, version, scrollToEnd = false }: { shopId: string; version: string; scrollToEnd?: boolean }) {
  const { t } = useT();
  const id = useId();
  const [topic, setTopic] = useState<Topic | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const settle = useSettle(version);

  // A long conversation opens at its end, where the latest reply is, just above this box.
  useEffect(() => {
    if (scrollToEnd) form.current?.scrollIntoView({ block: "end" });
  }, [scrollToEnd]);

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
      const r = await sendSupportMessage({ shop: shopId, topic, body });
      if (r.ok) {
        setBody("");
        setTopic(null);
        setSent(true);
        settle();
      } else {
        setError(r.error);
      }
    });
  };

  return (
    <form ref={form} onSubmit={submit} className="space-y-4" noValidate>
      <fieldset>
        <legend className={label}>{t("contact.topicLegend")}</legend>
        <div className="flex flex-wrap gap-2">
          {TOPICS.map((k) => {
            const on = topic === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => setTopic(on ? null : k)}
                className={`${chip} ${on ? chipOn : ""}`}
              >
                {t(TOPIC_LABEL[k])}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div>
        <label htmlFor={`${id}-body`} className={label}>{t("contact.message")}</label>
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
        <p id={`${id}-hint`} className={hint}>{t("contact.messageHint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="submit" className={btnPrimary} disabled={pending}>
          <IconSend size={16} /> {pending ? t("contact.sending") : t("contact.send")}
        </button>
        {/* Always on the page, so screen readers announce what appears in them. */}
        <p id={`${id}-error`} role="alert" className={errorText}>{error ? t(error) : ""}</p>
        <p role="status" className="text-sm text-muted">{sent ? t("contact.sent") : ""}</p>
      </div>
    </form>
  );
}

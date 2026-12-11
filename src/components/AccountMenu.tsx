"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { Avatar } from "./Avatar";
import { IconChat } from "./icons";
import { useSignOut } from "./SignOutButton";

/**
 * The account button at the end of the header: who is signed in, Contact Takara and Sign out.
 * Sign out sits here (not only at the bottom of the Shop page) so a pitch can always go back to
 * the sign-in screen in two taps.
 */
export function AccountMenu({ userId, name, phone, unread = 0 }: { userId: string; name: string | null; phone: string; unread?: number }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [pending, signOut] = useSignOut(userId);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="relative flex size-10 items-center justify-center rounded-full hover:bg-raised"
      >
        {name ? (
          <Avatar name={name} size={30} />
        ) : (
          <span aria-hidden="true" className="flex size-[30px] items-center justify-center rounded-full bg-gold-soft text-ink ring-1 ring-gold/20">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
            </svg>
          </span>
        )}
        <span className="sr-only">{t("nav.account")}</span>
        {unread > 0 && <span aria-hidden="true" className="absolute end-1 top-1 size-2.5 rounded-full bg-gold ring-2 ring-paper" />}
      </button>
      {open && (
        <div id={id} className="absolute end-0 top-full z-40 mt-1 w-64 rounded-[3px] border border-line bg-surface p-2 shadow-lg">
          <div className="flex items-center gap-3 px-2 py-2">
            {name && <Avatar name={name} size={36} />}
            <div className="min-w-0">
              {name && <p className="truncate font-medium">{name}</p>}
              <p className="truncate text-[13px] text-muted" dir="ltr">{phone}</p>
            </div>
          </div>
          <hr className="my-1 border-line" />
          <Link href="/contact" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-2.5 rounded-[2px] px-2 hover:bg-raised">
            <IconChat size={17} className="text-muted" />
            <span className="flex-1">{t("nav.contact")}</span>
            {unread > 0 && <span className="rounded-full bg-gold-soft px-2 text-[12px] font-semibold text-gold">{unread}</span>}
          </Link>
          <button type="button" onClick={signOut} disabled={pending} className="flex min-h-11 w-full items-center rounded-[2px] px-2 text-start hover:bg-raised">
            {t("nav.signOut")}
          </button>
        </div>
      )}
    </div>
  );
}

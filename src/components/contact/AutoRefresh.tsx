"use client";
/**
 * No realtime in this app: while the page is on screen it reloads its server data every `every`
 * ms, and straight away when the tab comes back into view, so new messages show up.
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSettle } from "./useSettle";

export function AutoRefresh({ every = 20_000, version }: { every?: number; version: string }) {
  const router = useRouter();
  const settle = useSettle(version);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      settle();
    };
    const id = setInterval(refresh, every);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [every, router, settle]);
  return null;
}

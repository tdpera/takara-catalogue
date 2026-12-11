"use client";
/**
 * After a server action or router.refresh(), Next re-renders the page in a transition, and on
 * pages where nothing else on screen updates that re-render can stay pending for good (a lost
 * wake-up in the React build Next ships; see components/admin/AdminForm.tsx). Any state update
 * wakes it. settle() nudges this component every 150 ms until `version` (something the server
 * render changes, e.g. the last message id) changes, for 3 s at most.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export function useSettle(version: string) {
  const [, nudge] = useState(0);
  const seen = useRef(version);
  const mounted = useRef(true);
  useEffect(() => {
    seen.current = version;
  }, [version]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return useCallback(() => {
    const before = seen.current;
    let tries = 0;
    const tick = () => {
      if (!mounted.current || seen.current !== before || ++tries > 20) return;
      nudge((n) => n + 1);
      setTimeout(tick, 150);
    };
    setTimeout(tick, 0);
  }, []);
}

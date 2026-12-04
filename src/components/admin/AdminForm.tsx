"use client";
/**
 * A form for the Takara dashboard's buttons (approve, suspend, the 3D pilot, the services).
 *
 * After the server action saves and revalidates, Next re-renders the page in a transition. On
 * these pages nothing else on screen ever updates, and that re-render could stay pending for
 * good (a lost wake-up in the React build Next ships), so the page kept showing the old state
 * until reloaded. Any other state update wakes it, so after the action this form nudges itself
 * every 150 ms until the new page is on screen (its children change), for 3 s at most.
 * Pages in the shop app don't need this: their header updates often enough to hide the problem.
 */
import { useEffect, useRef, useState } from "react";

export function AdminForm({
  action,
  className,
  children,
}: {
  action: (form: FormData) => Promise<void>;
  className?: string;
  children: React.ReactNode;
}) {
  const [, nudge] = useState(0);
  // Counts renders with new children: the page around this form was re-rendered by the server.
  const shown = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    shown.current++;
  }, [children]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return (
    <form
      className={className}
      action={async (form) => {
        const before = shown.current;
        await action(form);
        // Outside the action: updates made while it runs would wait for it.
        let tries = 0;
        const tick = () => {
          if (!mounted.current || shown.current !== before || ++tries > 20) return;
          nudge((n) => n + 1);
          setTimeout(tick, 150);
        };
        setTimeout(tick, 0);
      }}
    >
      {children}
    </form>
  );
}

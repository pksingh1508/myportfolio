"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useColorMode } from "../../lib/use-color-mode";
import { useReducedMotionPreference } from "../../lib/use-reduced-motion";
import type { CompanionView } from "./companion-view";

/** After the page-load entrance and the hero display, which matter more. */
const START_MS = 2100;

/**
 * The object that follows the page from the hero to the footer (see
 * companion-view.ts). Purely decorative: it sits between the section
 * backgrounds and the text, takes no pointer events, and is absent without
 * JavaScript or WebGL, with Save-Data, and with reduced motion.
 */
export default function Companion() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<CompanionView | null>(null);
  const mode = useColorMode();
  const latestMode = useRef(mode);
  const reducedMotion = useReducedMotionPreference();
  // The project modal has its own URL while the homepage stays underneath.
  const covered = usePathname() !== "/";
  const latestCovered = useRef(covered);

  useEffect(() => {
    latestMode.current = mode;
    if (mode) view.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    latestCovered.current = covered;
    view.current?.setCovered(covered);
  }, [covered]);

  useEffect(() => {
    const element = host.current;
    if (!element || reducedMotion) return;
    const { connection } = navigator as { connection?: { saveData?: boolean } };
    if (connection?.saveData) return;
    let cancelled = false;
    let cancelIdle = () => {};
    const drop = () => {
      view.current?.dispose();
      view.current = null;
    };
    const start = async () => {
      const { createCompanionView } = await import("./companion-view");
      if (cancelled) return;
      const created = await createCompanionView(element, {
        mode: latestMode.current ?? "light",
        onFail: drop,
      });
      if (cancelled) {
        created.dispose();
        return;
      }
      view.current = created;
      if (latestMode.current) created.setMode(latestMode.current);
      created.setCovered(latestCovered.current);
    };
    // Without WebGL the page is complete as it is.
    const begin = () => start().catch(() => {});
    let timer = 0;
    const load = () => {
      timer = window.setTimeout(() => {
        // Safari has no idle callback.
        if (typeof window.requestIdleCallback !== "function") {
          begin();
          return;
        }
        const id = window.requestIdleCallback(begin, { timeout: 2000 });
        cancelIdle = () => window.cancelIdleCallback(id);
      }, Math.max(0, START_MS - performance.now()));
    };
    if (document.readyState === "complete") load();
    else window.addEventListener("load", load, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", load);
      window.clearTimeout(timer);
      cancelIdle();
      drop();
    };
  }, [reducedMotion]);

  return <div ref={host} className="companion" aria-hidden="true" />;
}

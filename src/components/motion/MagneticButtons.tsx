"use client";

import { useEffect } from "react";

/** How far a button leans toward the pointer, as a share of the distance. */
const PULL = { x: 0.16, y: 0.24 };

/**
 * Pill buttons lean toward a mouse that is over them and spring back when it
 * leaves. One listener serves the whole site; CSS owns the motion through
 * the separate `translate` property, so press and hover transforms still
 * work. Touch, keyboard, and reduced motion keep the buttons still.
 */
export default function MagneticButtons() {
  useEffect(() => {
    const query = window.matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    let button: HTMLElement | null = null;
    let box: DOMRect | null = null;
    const release = () => {
      button?.style.removeProperty("translate");
      button = null;
      box = null;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !query.matches) return;
      const next = event.target instanceof Element ? event.target.closest<HTMLElement>(".btn") : null;
      if (next !== button) {
        release();
        button = next;
        // Measured at rest, so the lean never feeds back into itself.
        box = next?.getBoundingClientRect() ?? null;
      }
      if (!button || !box) return;
      const x = (event.clientX - box.left - box.width / 2) * PULL.x;
      const y = (event.clientY - box.top - box.height / 2) * PULL.y;
      button.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", release);
    window.addEventListener("scroll", release, { passive: true });
    return () => {
      release();
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", release);
      window.removeEventListener("scroll", release);
    };
  }, []);

  return null;
}

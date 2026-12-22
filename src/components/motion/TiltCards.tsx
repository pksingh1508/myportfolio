"use client";

import { useEffect } from "react";

/** Largest lean, in degrees, at the edge of a card. */
const LEAN = 5;

/**
 * Cards marked `data-tilt` lean toward a mouse that is over them and settle
 * when it leaves; the attribute's value overrides the largest lean. One
 * listener serves the whole site. It writes only the separate `rotate`
 * property, so scroll and hover transforms stay with CSS, which also owns the
 * easing (see "Tilt" in styles/utilities.css). Touch, keyboard, and reduced
 * motion keep the cards still.
 */
export default function TiltCards() {
  useEffect(() => {
    const query = window.matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    let card: HTMLElement | null = null;
    let frame = 0;
    let x = 0;
    let y = 0;
    const release = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      card?.style.removeProperty("rotate");
      card = null;
    };
    const write = () => {
      frame = 0;
      if (!card) return;
      const box = card.getBoundingClientRect();
      const across = Math.max(-1, Math.min(1, ((x - box.left) / box.width) * 2 - 1));
      const down = Math.max(-1, Math.min(1, ((y - box.top) / box.height) * 2 - 1));
      const most = Number(card.dataset.tilt) || LEAN;
      const angle = Math.min(1, Math.hypot(across, down)) * most;
      card.style.rotate = `${(-down).toFixed(3)} ${across.toFixed(3)} 0 ${angle.toFixed(2)}deg`;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !query.matches) return;
      const next =
        event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tilt]") : null;
      if (next !== card) {
        release();
        card = next;
      }
      if (!card) return;
      x = event.clientX;
      y = event.clientY;
      frame ||= requestAnimationFrame(write);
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

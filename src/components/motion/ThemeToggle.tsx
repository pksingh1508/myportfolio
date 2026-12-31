"use client";

import { useEffect, useId, useRef } from "react";
import { THEME_COLORS, THEME_STORAGE_KEY, type ColorMode } from "../../lib/theme";
import { readColorMode, useColorMode } from "../../lib/use-color-mode";

// The solid center of ink.webp spans 28% of the texture. Leave a small
// margin so the last filament and its highlight clear the far corner.
const SOLID_RADIUS = 0.134;
/** Cross-fade length where view transitions are unavailable. */
const FADE_MS = 420;

function applyMode(mode: ColorMode) {
  document.documentElement.dataset.mode = mode;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLORS[mode]));
}

function storedMode(): ColorMode | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Light/dark switch in the header. The pre-paint script in the root layout
 * has already applied the mode, so this island only reads it, flips it, and
 * remembers an explicit choice. Until a choice exists the page follows the
 * system preference live.
 *
 * The dark snapshot always sits on top. The same ink mask spreads
 * from the switch on the way in and drains back into it on the way out.
 */
export default function ThemeToggle() {
  const inkReady = useRef(false);
  const fadeTimer = useRef<number | undefined>(undefined);
  const active = useRef<{ transition: ViewTransition; target: ColorMode } | null>(null);
  const maskId = useId();
  // The server cannot know the mode; render "unknown" there and on the
  // hydration pass, then read the real value.
  const mode = useColorMode();

  useEffect(() => {
    applyMode(readColorMode());
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const { connection } = navigator as { connection?: { saveData?: boolean } };
    if (
      typeof document.startViewTransition === "function" &&
      motion.matches &&
      !connection?.saveData &&
      CSS.supports("mask-size", "cover")
    ) {
      // Don't hold up the first click on a slow connection or a failed asset.
      const textures = ["ink", "rim"].map((name) => {
        const image = new Image();
        image.fetchPriority = "low";
        image.src = `/images/theme/${name}.webp`;
        return image.decode();
      });
      void Promise.all(textures).then(
        () => { inkReady.current = true; },
        () => { /* Keep the color fade if either texture is unavailable. */ },
      );
    }
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = (event: MediaQueryListEvent) => {
      if (storedMode()) return;
      applyMode(event.matches ? "dark" : "light");
    };
    system.addEventListener("change", onSystemChange);
    return () => {
      window.clearTimeout(fadeTimer.current);
      delete document.documentElement.dataset.themeFade;
      system.removeEventListener("change", onSystemChange);
      active.current?.transition.skipTransition();
    };
  }, []);

  const toggle = (button: HTMLButtonElement, pointer: boolean) => {
    const root = document.documentElement;
    window.clearTimeout(fadeTimer.current);
    delete root.dataset.themeFade;
    const running = active.current;
    const current = running?.target ?? readColorMode();
    const next: ColorMode = current === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* The switch still works for this visit. */
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Keep both snapshots intact while retracing a partially drawn spill.
    // The live page catches up to the final choice when the mask settles.
    if (running && !reduced && pointer) {
      const layers = document.getAnimations().filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === "ink-spread" &&
          animation.playState === "running",
      );
      if (layers.length) {
        running.target = next;
        layers.forEach((layer) => layer.reverse());
        return;
      }
    }

    if (running || reduced || !pointer) {
      active.current?.transition.skipTransition();
      active.current = null;
      applyMode(next);
      return;
    }

    if (!inkReady.current) {
      root.dataset.themeFade = "";
      applyMode(next);
      fadeTimer.current = window.setTimeout(() => delete root.dataset.themeFade, FADE_MS);
      return;
    }

    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    root.style.setProperty("--ink-x", `${x}px`);
    root.style.setProperty("--ink-y", `${y}px`);
    root.style.setProperty("--ink-size", `${radius / SOLID_RADIUS}px`);
    root.dataset.themeSwitch = next;
    const transition = document.startViewTransition(() => {
      if (active.current?.transition === transition) applyMode(next);
    });
    active.current = { transition, target: next };
    // Some browsers hit-test the snapshot as <html> during a transition.
    // Forward only pointer clicks over the original control in that case.
    const onSnapshotClick = (click: MouseEvent) => {
      if (
        click.target === root && click.detail > 0 &&
        click.clientX >= rect.left && click.clientX <= rect.right &&
        click.clientY >= rect.top && click.clientY <= rect.bottom
      ) {
        toggle(button, true);
      }
    };
    document.addEventListener("click", onSnapshotClick);
    void transition.ready.catch(() => { /* The browser skipped the animation. */ });
    void transition.finished.finally(() => {
      document.removeEventListener("click", onSnapshotClick);
      const pending = active.current;
      if (pending && pending.transition !== transition) return;
      if (pending && pending.target !== next) applyMode(pending.target);
      active.current = null;
      delete root.dataset.themeSwitch;
      root.style.removeProperty("--ink-x");
      root.style.removeProperty("--ink-y");
      root.style.removeProperty("--ink-size");
    });
  };

  const dark = mode === "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label="Dark theme"
      aria-pressed={mode === null ? undefined : dark}
      onClick={(event) => toggle(event.currentTarget, event.detail > 0)}
    >
      <svg className="theme-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <mask id={maskId}>
          <rect width="24" height="24" fill="#fff" />
          <circle className="theme-icon-cutout" cx="17" cy="7" r="5.5" fill="#000" />
        </mask>
        <circle
          className="theme-icon-core"
          cx="12"
          cy="12"
          r="5"
          fill="currentColor"
          mask={`url(#${maskId})`}
        />
        <g className="theme-icon-rays" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M12 2.5v1.8M12 19.7v1.8M2.5 12h1.8M19.7 12h1.8M5.3 5.3l1.27 1.27M17.43 17.43l1.27 1.27M5.3 18.7l1.27-1.27M17.43 6.57l1.27-1.27" />
        </g>
      </svg>
    </button>
  );
}

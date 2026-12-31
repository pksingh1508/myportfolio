"use client";

import { useEffect, useId, useRef } from "react";
import { THEME_COLORS, THEME_STORAGE_KEY, type ColorMode } from "../../lib/theme";
import { readColorMode, useColorMode } from "../../lib/use-color-mode";

// A scoped transition leaves the viewport overlay outside the snapshots.
// Older engines can still use the document-wide ink wipe.
function canRefract(
  element: HTMLElement,
): element is HTMLElement & Pick<Document, "startViewTransition"> {
  return (
    "startViewTransition" in element &&
    typeof element.startViewTransition === "function" &&
    CSS.supports("backdrop-filter", "url(#ink-refraction)")
  );
}

function inkAnimations() {
  return document.getAnimations().filter(
    (animation) => animation instanceof CSSAnimation && animation.animationName === "ink-spread",
  );
}

function loadTexture(name: string) {
  const image = new Image();
  image.fetchPriority = "low";
  image.src = `/images/theme/${name}.webp`;
  return image.decode().then(() => image.src);
}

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
  const flowMap = useRef<SVGFEImageElement>(null);
  const displacement = useRef<SVGFEDisplacementMapElement>(null);
  const flowReady = useRef(false);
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
      CSS.supports("mask-size", "cover") &&
      CSS.supports("width", "round(down, mod(9px, 8px), 1px)") &&
      "registerProperty" in CSS
    ) {
      // Don't hold up the first click on a slow connection or a failed asset.
      const textures = [loadTexture("ink"), loadTexture("rim")];
      // A missing flow map must never shift the whole page.
      const map = flowMap.current;
      if (map && canRefract(document.body)) {
        void loadTexture("flow").then(
          (src) => {
            map.setAttribute("href", src);
            flowReady.current = true;
          },
          () => { /* Keep the plain ink wipe. */ },
        );
      }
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
      const layers = inkAnimations().filter((layer) => layer.playState === "running");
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
    // Each frame starts at (72%, 5.5%). Fit both sides of the switch so
    // adjacent frames never enter the viewport, even on narrow phones.
    const width = Math.ceil(Math.max(x / 0.72, (innerWidth - x) / 0.28));
    const height = Math.ceil(Math.max(y / 0.055, (innerHeight - y) / 0.945));
    root.style.setProperty("--ink-width", `${width}px`);
    root.style.setProperty("--ink-height", `${height}px`);
    const left = Math.round(x - width * 0.72);
    const top = Math.round(y - height * 0.055);
    root.style.setProperty("--ink-x", `${left}px`);
    root.style.setProperty("--ink-y", `${top}px`);
    root.dataset.themeSwitch = next;
    const map = flowMap.current;
    const scope = map && flowReady.current && canRefract(document.body) ? document.body : document;
    if (scope !== document && map) {
      root.dataset.inkFlow = "";
      root.style.setProperty("--ink-scroll", `${window.scrollY}px`);
      root.style.setProperty("--ink-source", `${x}px ${y}px`);
      map.setAttribute("width", String(width * 12));
      map.setAttribute("height", String(height * 8));
      map.setAttribute("x", String(left));
      map.setAttribute("y", String(top));
      displacement.current?.setAttribute("scale", String(Math.min(64, innerWidth * 0.068)));
    }
    const transition = scope.startViewTransition(() => {
      if (active.current?.transition === transition) applyMode(next);
    });
    active.current = { transition, target: next };
    // Some browsers hit-test the snapshot as the transition scope.
    // Forward only pointer clicks over the original control in that case.
    const onSnapshotClick = (click: MouseEvent) => {
      if (
        (click.target === root || click.target === scope) && click.detail > 0 &&
        click.clientX >= rect.left && click.clientX <= rect.right &&
        click.clientY >= rect.top && click.clientY <= rect.bottom
      ) {
        toggle(button, true);
      }
    };
    document.addEventListener("click", onSnapshotClick);
    let frameRequest = 0;
    const skip = () => transition.skipTransition();
    // A scrolled or resized viewport no longer matches the captured area.
    if (scope !== document) {
      window.addEventListener("scroll", skip, { once: true });
      window.addEventListener("resize", skip, { once: true });
    }
    void transition.ready.then(() => {
      if (scope === document || !map) return;
      const clock = inkAnimations()[0]?.effect;
      if (!clock) return;

      // The red and green channels encode offsets along each filament.
      // Read the mask's own clock so a second tap also reverses refraction.
      let last = -1;
      const sample = () => {
        if (active.current?.transition !== transition) return;
        const progress = clock.getComputedTiming().progress;
        if (progress == null) return;
        const frame = Math.round(progress * 95);
        if (frame !== last) {
          map.setAttribute("x", String(left - (frame % 12) * width));
          map.setAttribute("y", String(top - Math.floor(frame / 12) * height));
          last = frame;
        }
        frameRequest = requestAnimationFrame(sample);
      };
      sample();
    }, () => { /* The browser skipped the animation. */ });
    void transition.finished.finally(() => {
      cancelAnimationFrame(frameRequest);
      window.removeEventListener("scroll", skip);
      window.removeEventListener("resize", skip);
      document.removeEventListener("click", onSnapshotClick);
      const pending = active.current;
      if (pending && pending.transition !== transition) return;
      if (pending && pending.target !== next) applyMode(pending.target);
      delete root.dataset.inkFlow;
      root.style.removeProperty("--ink-scroll");
      root.style.removeProperty("--ink-source");
      active.current = null;
      delete root.dataset.themeSwitch;
      root.style.removeProperty("--ink-x");
      root.style.removeProperty("--ink-y");
      root.style.removeProperty("--ink-width");
      root.style.removeProperty("--ink-height");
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
        <defs>
          <filter id="ink-refraction" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage
              ref={flowMap}
              preserveAspectRatio="none"
              result="flow"
            />
            <feDisplacementMap
              ref={displacement}
              in="SourceGraphic"
              in2="flow"
              xChannelSelector="R"
              yChannelSelector="G"
              scale="0"
            />
          </filter>
        </defs>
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

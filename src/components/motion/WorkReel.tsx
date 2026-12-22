"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { smoothDamp } from "../../lib/spring";
import { ArrowIcon } from "../ui/Icons";
import { createStrip, stripToScreen, type Strip, type StripGeometry } from "./reel-strip";

type WorkReelProps = {
  readonly slugs: readonly string[];
  /** One server-rendered `.stack-slot` per slug, in the same order. */
  readonly children: ReactNode;
};

/** Same range as "The reel" in src/app/styles; outside it the cards are a list. */
const REEL_QUERY = "(min-height: 600px) and (prefers-reduced-motion: no-preference)";
/** Seconds the strip takes to catch up with the scroll, a drag, and a glide. */
const SCROLL_TIME = 0.16;
const DRAG_TIME = 0.045;
const GLIDE_TIME = 0.24;
/** The ripple gathers and settles a little behind the movement. */
const WAVE_TIME = 0.2;
/** Panels per second at which the ripple is most of the way to full height. */
const WAVE_SPEED = 3.2;
/** Scrolling has stopped after this long: the nearest project moves to center. */
const IDLE_MS = 150;
/** Movement below this many pixels is a click. */
const CLICK_SLOP = 6;
/** Seconds of its own speed a released strip travels before it settles. */
const THROW = 0.2;
/** Share of each scroll step that moves evenly; the rest eases at projects. */
const EVEN = 0.2;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Scroll to strip: slow around each project, quick between two. */
function ease(progress: number) {
  const whole = Math.floor(progress);
  const f = progress - whole;
  return whole + EVEN * f + (1 - EVEN) * f * f * f * (f * (6 * f - 15) + 10);
}

/** Strip to scroll. `ease` only ever rises, so halving finds the answer. */
function unease(position: number) {
  const whole = Math.floor(position);
  let low = whole;
  let high = whole + 1;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (ease(middle) < position) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/**
 * Selected work as a film strip (owner reference, 2026-12-21): the projects
 * run edge to edge in one band that is flat in the middle, flares toward the
 * sides, and ripples while it moves. Scrolling through the pinned stage moves
 * it, and so do dragging, swiping, the arrows, and a click on a neighbour.
 *
 * The page's scroll position is the only clock. A drag moves the strip and
 * writes the matching scroll position, so the two never disagree and Back,
 * the scrollbar, and the keyboard keep working. Vertical wheel and touch
 * input is never intercepted.
 *
 * The canvas draws only moving pictures. At rest the current project's real
 * frame (DeckShot) lies exactly over its panel, which keeps it sharp and lets
 * it fly into the project modal. The details stay HTML throughout: all
 * projects are in the document, one is shown, and focus brings up its own.
 * Without WebGL the frames cross-fade in the same layout. Without JavaScript,
 * with reduced motion, or on very short screens the cards are a plain list.
 */
export default function WorkReel({ slugs, children }: WorkReelProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const goBy = useRef<(step: number) => void>(() => {});
  const redraw = useRef<() => void>(() => {});
  const pathname = usePathname();
  const lifted = slugs.findIndex((slug) => pathname === `/work/${slug}`);
  const hidden = useRef(lifted);
  const [active, setActive] = useState(0);
  const last = slugs.length - 1;

  useLayoutEffect(() => {
    hidden.current = lifted;
    redraw.current();
  }, [lifted]);

  useEffect(() => {
    const track = root.current;
    const stage = track?.querySelector<HTMLElement>(".reel-stage");
    const host = canvasHost.current;
    if (!track || !stage || !host) return;
    const query = window.matchMedia(REEL_QUERY);
    let stop: (() => void) | null = null;

    const start = () => {
      const slots = Array.from(stage.querySelectorAll<HTMLElement>(".stack-slot"));
      const frames = slots.map((slot) => slot.querySelector<HTMLElement>(".stack-frame"));
      const canvas = document.createElement("canvas");
      const cleanup = new AbortController();
      const { signal } = cleanup;
      let strip: Strip | null = createStrip(canvas, slots.length, window.innerWidth < 1024 ? 0 : 0.5);
      let geometry: StripGeometry | null = null;

      let mode: "scroll" | "drag" | "glide" = "scroll";
      let position = 0;
      let target = 0;
      /** Lets the strip rest centered while the scroll rests between projects. */
      let bias = 0;
      const spring = { velocity: 0 };
      let wave = 0;
      const waveSpring = { velocity: 0 };
      let shown = -1;
      let frame = 0;
      let previous = 0;
      let visible = false;
      let idle = 0;
      let lastScroll = window.scrollY;
      /** Distance between the page and where the strip wants it to be. */
      let slack = 0;
      const slackSpring = { velocity: 0 };

      const travel = () => Math.max(1, track.offsetHeight - stage.offsetHeight);
      const trackTop = () => track.getBoundingClientRect().top + window.scrollY;
      const progress = () => clamp((window.scrollY - trackTop()) / travel(), 0, 1) * last;
      const scrollFor = (at: number) =>
        trackTop() + (unease(clamp(at, 0, last)) / last) * travel();
      /** The strip leads and the page follows, closing any gap smoothly. */
      const lead = (next: "drag" | "glide") => {
        window.clearTimeout(idle);
        if (mode === "scroll") {
          slack = window.scrollY - scrollFor(position);
          slackSpring.velocity = 0;
          lastScroll = window.scrollY;
        }
        mode = next;
      };
      const writeScroll = (dt: number) => {
        slack = smoothDamp(slack, 0, slackSpring, GLIDE_TIME, dt);
        window.scrollTo({ top: scrollFor(position) + slack, behavior: "instant" });
        lastScroll = window.scrollY;
      };

      const show = (index: number) => {
        if (index === shown) return;
        shown = index;
        slots.forEach((slot, at) => slot.toggleAttribute("data-active", at === index));
        setActive(index);
      };
      const draw = () => {
        strip?.draw(position, wave, hidden.current < 0 ? null : hidden.current);
        show(clamp(Math.round(position), 0, last));
      };
      const rest = () => {
        position = target;
        spring.velocity = 0;
        wave = 0;
        waveSpring.velocity = 0;
        draw();
        if (Number.isInteger(position)) delete track.dataset.moving;
      };

      const tick = (now: number) => {
        const dt = Math.min((now - previous) / 1000, 1 / 30);
        previous = now;
        // Something else moved the page (a link, the scrollbar): it wins.
        if (Math.abs(window.scrollY - lastScroll) > 2) release();
        const time = mode === "drag" ? DRAG_TIME : mode === "glide" ? GLIDE_TIME : SCROLL_TIME;
        position = smoothDamp(position, target, spring, time, dt);
        const push = Math.tanh(spring.velocity / WAVE_SPEED);
        wave = smoothDamp(wave, push, waveSpring, WAVE_TIME, dt);
        const there = Math.abs(position - target) < 0.001 && Math.abs(spring.velocity) < 0.02;
        if (mode !== "scroll") writeScroll(dt);
        if (mode === "glide" && there && Math.abs(slack) < 1) {
          bias = target - ease(progress());
          mode = "scroll";
        }
        if (there && mode !== "glide" && Math.abs(wave) < 0.006) {
          frame = 0;
          rest();
          return;
        }
        draw();
        frame = requestAnimationFrame(tick);
      };
      const wake = () => {
        // The canvas takes over from the frame the moment anything moves.
        if (strip) track.dataset.moving = "";
        if (frame || !visible) return;
        previous = performance.now();
        frame = requestAnimationFrame(tick);
      };

      const follow = () => {
        const at = clamp(ease(progress()) + bias, 0, last);
        const whole = Math.round(at);
        target = Math.abs(at - whole) < 1e-4 ? whole : at;
        if (Math.abs(target - position) > 0.0005) wake();
      };
      const settle = () => {
        if (mode !== "scroll") return;
        bias = Math.round(target) - ease(progress());
        follow();
      };
      const onScroll = () => {
        if (mode !== "scroll") return;
        const moved = Math.abs(window.scrollY - lastScroll);
        lastScroll = window.scrollY;
        if (!moved) return;
        bias *= Math.exp((-3 * moved * last) / travel());
        follow();
        window.clearTimeout(idle);
        idle = window.setTimeout(settle, IDLE_MS);
      };
      const glide = (to: number) => {
        lead("glide");
        target = clamp(to, 0, last);
        wake();
      };
      /** The visitor scrolls: stop moving the page for them, where it is. */
      const release = () => {
        if (mode !== "glide") return;
        mode = "scroll";
        bias = position - ease(progress());
        // After a jump the strip follows the page, not the other way round.
        if (Math.abs(bias) > 0.6) bias = 0;
        follow();
        window.clearTimeout(idle);
        idle = window.setTimeout(settle, IDLE_MS);
      };
      goBy.current = (step) => glide((mode === "glide" ? target : shown) + step);

      const measure = () => {
        const shot = slots[Math.max(shown, 0)].querySelector<HTMLElement>(".deck-shot");
        if (!shot || !stage.clientWidth) return;
        const style = getComputedStyle(stage);
        geometry = {
          width: stage.clientWidth,
          height: stage.clientHeight,
          panelWidth: shot.offsetWidth,
          panelHeight: shot.offsetHeight,
          centerY: shot.offsetTop + shot.offsetHeight / 2,
          gap: parseFloat(style.getPropertyValue("--reel-gap")) || 10,
          flare: parseFloat(style.getPropertyValue("--reel-flare")) || 0.9,
        };
        strip?.setGeometry(geometry);
        slots.forEach((_, index) => picture(index));
        if (mode === "scroll") {
          bias = Math.round(ease(progress())) - ease(progress());
          target = clamp(Math.round(ease(progress())), 0, last);
          rest();
        } else draw();
      };

      /** An app without a screenshot: its icon on the same plate the CSS draws. */
      const drawPlate = (shot: HTMLElement, icon: HTMLImageElement) => {
        const scale = 2;
        const plate = document.createElement("canvas");
        plate.width = shot.offsetWidth * scale;
        plate.height = shot.offsetHeight * scale;
        const context = plate.getContext("2d");
        if (!context) return null;
        context.scale(scale, scale);
        const shade = context.createLinearGradient(0, 0, 0, shot.offsetHeight);
        shade.addColorStop(0, "#222222");
        shade.addColorStop(1, "#111111");
        context.fillStyle = shade;
        context.fillRect(0, 0, shot.offsetWidth, shot.offsetHeight);
        const size = icon.offsetWidth;
        const x = (shot.offsetWidth - size) / 2;
        const y = (shot.offsetHeight - size) / 2;
        context.beginPath();
        context.roundRect(x, y, size, size, parseFloat(getComputedStyle(icon).borderRadius) || 0);
        context.clip();
        context.imageSmoothingQuality = "high";
        context.drawImage(icon, x, y, size, size);
        return plate;
      };
      const pictured = new Set<number>();
      const picture = (index: number) => {
        const shot = slots[index].querySelector<HTMLElement>(".deck-shot");
        const image = shot?.querySelector("img");
        if (!shot || !image?.complete || !image.naturalWidth || !strip) return;
        if (frames[index]?.dataset.kind === "plate") {
          const plate = drawPlate(shot, image);
          if (plate) strip.setPicture(index, plate, true);
          return;
        }
        if (pictured.has(index)) return;
        pictured.add(index);
        // Decoded off the main thread, so a slide never waits for it.
        createImageBitmap(image).then(
          (bitmap) => {
            if (!signal.aborted) {
              strip?.setPicture(index, bitmap, false);
              if (!frame) draw();
            }
            bitmap.close();
          },
          () => pictured.delete(index),
        );
      };

      let press: { id: number; x: number; from: number; dragged: boolean } | null = null;
      const pitch = () => (geometry ? geometry.panelWidth + geometry.gap : 1);
      const pull = (at: number) => {
        // Past either end the strip gives a little, then resists.
        const over = at < 0 ? at : at > last ? at - last : 0;
        return over ? at - over + 0.35 * Math.tanh(over / 0.7) : at;
      };
      const drop = () => {
        const thrown = position + clamp(spring.velocity * THROW, -1.2, 1.2);
        glide(Math.round(thrown));
      };
      /** Which strip slot is under a screen position; the ends wrap. */
      const slotAt = (clientX: number) => {
        if (!geometry) return shown;
        const x = clientX - stage.getBoundingClientRect().left - geometry.width / 2;
        for (let slot = shown - 3; slot <= shown + 3; slot += 1) {
          if (x < stripToScreen((slot - position + 0.5) * pitch(), geometry)) return slot;
        }
        return shown;
      };
      const open = () => {
        const link = slots[shown].querySelector<HTMLAnchorElement>(".stack-cta");
        link?.focus({ preventScroll: true });
        link?.click();
      };

      host.addEventListener(
        "pointerdown",
        (event) => {
          if (!event.isPrimary || event.button !== 0) return;
          press = { id: event.pointerId, x: event.clientX, from: position, dragged: false };
        },
        { signal },
      );
      host.addEventListener(
        "pointermove",
        (event) => {
          if (event.pointerId !== press?.id) return;
          const dx = event.clientX - press.x;
          if (!press.dragged) {
            if (Math.abs(dx) < CLICK_SLOP) return;
            press = { ...press, x: event.clientX, from: position, dragged: true };
            host.setPointerCapture(event.pointerId);
            host.dataset.dragging = "";
            lead("drag");
          }
          target = pull(press.from - (event.clientX - press.x) / pitch());
          wake();
        },
        { signal },
      );
      const lift = (event: PointerEvent) => {
        if (event.pointerId !== press?.id) return;
        const { dragged } = press;
        press = null;
        delete host.dataset.dragging;
        if (dragged) {
          drop();
          return;
        }
        if (event.type !== "pointerup" || !geometry) return;
        const y = event.clientY - stage.getBoundingClientRect().top;
        if (Math.abs(y - geometry.centerY) > geometry.panelHeight * 0.95) return;
        const slot = slotAt(event.clientX);
        if (slot === shown) open();
        else glide((slot + slots.length) % slots.length);
      };
      host.addEventListener("pointerup", lift, { signal });
      host.addEventListener("pointercancel", lift, { signal });

      // A sideways trackpad swipe over the strip slides it. Vertical wheel
      // input is left alone.
      let swipe = 0;
      host.addEventListener(
        "wheel",
        (event) => {
          if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
          event.preventDefault();
          if (press) return;
          if (mode !== "drag") {
            lead("drag");
            target = position;
          }
          target = pull(clamp(target + event.deltaX / pitch(), -0.6, last + 0.6));
          wake();
          window.clearTimeout(swipe);
          swipe = window.setTimeout(drop, 90);
        },
        { signal, passive: false },
      );
      window.addEventListener(
        "wheel",
        (event) => {
          if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) release();
        },
        { signal, passive: true },
      );
      window.addEventListener("touchstart", release, { signal, passive: true });
      window.addEventListener(
        "keydown",
        (event) => {
          if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(event.key)) release();
        },
        { signal },
      );
      // A link elsewhere may start its own smooth scroll.
      window.addEventListener(
        "click",
        (event) => {
          if (!track.contains(event.target as Node)) release();
        },
        { signal, capture: true },
      );
      window.addEventListener("scroll", onScroll, { signal, passive: true });

      slots.forEach((slot, index) => {
        slot.addEventListener(
          "focusin",
          () => {
            // After the browser's own scroll to the focused link.
            requestAnimationFrame(() => {
              if (!signal.aborted && index !== shown && mode !== "drag") glide(index);
            });
          },
          { signal },
        );
        slot.querySelector("img")?.addEventListener(
          "load",
          () => {
            picture(index);
            if (!frame) draw();
          },
          { signal },
        );
      });
      canvas.addEventListener(
        "webglcontextlost",
        () => {
          // The page's own frames cross-fade from here on.
          strip = null;
          delete track.dataset.moving;
          delete track.dataset.strip;
          canvas.remove();
        },
        { signal },
      );

      if (strip) {
        host.append(canvas);
        track.dataset.strip = "";
      }
      const resizer = new ResizeObserver(measure);
      resizer.observe(stage);
      const watcher = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible && mode === "scroll") follow();
        else if (visible) wake();
        else {
          mode = "scroll";
          cancelAnimationFrame(frame);
          frame = 0;
          target = clamp(Math.round(ease(progress())), 0, last);
          rest();
        }
      });
      watcher.observe(stage);
      measure();
      redraw.current = () => {
        if (!frame) draw();
      };

      return () => {
        cleanup.abort();
        cancelAnimationFrame(frame);
        window.clearTimeout(idle);
        window.clearTimeout(swipe);
        resizer.disconnect();
        watcher.disconnect();
        strip?.dispose();
        canvas.remove();
        delete track.dataset.moving;
        delete track.dataset.strip;
        redraw.current = () => {};
        goBy.current = () => {};
      };
    };

    const sync = () => {
      stop?.();
      stop = query.matches ? start() : null;
    };
    sync();
    query.addEventListener("change", sync);
    return () => {
      query.removeEventListener("change", sync);
      stop?.();
    };
  }, [last]);

  return (
    <div ref={root} className="work-reel" style={{ "--count": slugs.length } as CSSProperties}>
      <div className="reel-stage">
        <span className="companion-slot" data-companion-slot="reel" aria-hidden="true" />
        <div ref={canvasHost} className="reel-canvas" aria-hidden="true" />
        <div className="reel-slots">{children}</div>
        <div className="reel-nav" role="group" aria-label="Browse projects">
          <button
            type="button"
            className="reel-step"
            aria-label="Previous project"
            disabled={active === 0}
            onClick={() => goBy.current(-1)}
          >
            <ArrowIcon direction="left" />
          </button>
          <span className="reel-count tnum" aria-hidden="true">
            {active + 1} / {slugs.length}
          </span>
          <button
            type="button"
            className="reel-step"
            aria-label="Next project"
            disabled={active === last}
            onClick={() => goBy.current(1)}
          >
            <ArrowIcon direction="right" />
          </button>
        </div>
      </div>
    </div>
  );
}

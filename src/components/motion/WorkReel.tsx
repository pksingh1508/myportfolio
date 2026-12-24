"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { smoothDamp } from "../../lib/spring";
import { ArrowIcon } from "../ui/Icons";

type WorkReelProps = {
  readonly titles: readonly string[];
  readonly thumbnails: readonly ReactNode[];
  readonly children: ReactNode;
};

/** Same range as "The slide stack" in src/app/styles; outside it the cards are a list. */
const REEL_QUERY = "(min-height: 700px) and (prefers-reduced-motion: no-preference)";
/** Seconds the stack takes to catch up with the scroll, a drag, and a glide. */
const SCROLL_TIME = 0.13;
const DRAG_TIME = 0.045;
const GLIDE_TIME = 0.13;
/** Scrolling has stopped after this long: the nearest project moves to center. */
const IDLE_MS = 150;
/** Movement below this many pixels is a click. */
const CLICK_SLOP = 6;
/** Seconds of its own speed a released stack travels before it settles. */
const THROW = 0.2;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * The front slide tips out toward the viewer. The next three advance along
 * the same diagonal, with earlier slides recycled behind the last project.
 * Only the artwork wraps. Navigation and page scroll have real endpoints.
 */
function pose(mount: HTMLElement, offset: number, count: number, width: number) {
  const depth = count > 4 && offset < -1 ? offset + count : offset;
  const exit = Math.max(0, -depth);
  const back = Math.max(0, depth);
  const alpha = clamp(Math.min(4 - back, 1 - exit * 1.25), 0, 1);
  if (!alpha) {
    mount.style.visibility = "hidden";
    return;
  }
  mount.style.visibility = "visible";
  mount.style.zIndex = String(10 - Math.floor(depth));
  mount.style.opacity = String(alpha);
  mount.style.transform = [
    `perspective(${width * 2.4}px)`,
    `translate3d(${back * 8 - exit * 22}%, ${exit * 82 - back * 11}%, ${width * (exit * 0.32 - back * 0.17)}px)`,
    `rotateX(${5 - exit * 65}deg) rotateY(${-10 - back * 4 + exit * 18}deg)`,
    `rotateZ(${back * 2 - exit * 14 - 2}deg)`,
  ].join(" ");
  mount.style.setProperty("--shade", String(Math.min(back * 0.32, 0.82)));
}

export default function WorkReel({ titles, thumbnails, children }: WorkReelProps) {
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const navigate = useRef<(index: number) => void>(() => {});
  const [active, setActive] = useState(0);
  const last = titles.length - 1;

  useEffect(() => {
    const track = root.current;
    const stage = track?.querySelector<HTMLElement>(".reel-stage");
    const host = surface.current;
    if (!track || !stage || !host) return;
    const query = window.matchMedia(REEL_QUERY);
    let stop: (() => void) | null = null;

    const start = () => {
      const slots = Array.from(stage.querySelectorAll<HTMLElement>(".stack-slot"));
      const mounts = slots.map((slot) => slot.querySelector<HTMLElement>(".slide-mount")!);
      const copies = slots.map((slot) => slot.querySelector<HTMLElement>(".stack-copy")!);
      let width = 1;
      const cleanup = new AbortController();
      const { signal } = cleanup;
      let mode: "scroll" | "drag" | "glide" = "scroll";
      let position = 0;
      let target = 0;
      /** Lets the stack rest centered while the scroll rests between projects. */
      let bias = 0;
      const spring = { velocity: 0 };
      let shown = -1;
      let frame = 0;
      let previous = 0;
      let visible = false;
      let idle = 0;
      let lastScroll = window.scrollY;
      /** Distance between the page and where the stack wants it to be. */
      let slack = 0;
      const slackSpring = { velocity: 0 };

      const travel = () => Math.max(1, track.offsetHeight - stage.offsetHeight);
      const trackTop = () => track.getBoundingClientRect().top + window.scrollY;
      const progress = () => clamp((window.scrollY - trackTop()) / travel(), 0, 1) * last;
      const scrollFor = (at: number) =>
        trackTop() + (clamp(at, 0, last) / Math.max(1, last)) * travel();
      /** The stack leads and the page follows, closing any gap smoothly. */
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
        slots.forEach((slot, at) => {
          slot.toggleAttribute("data-active", at === index);
          copies[at].inert = at !== index;
        });
        setActive(index);
      };
      const draw = () => {
        mounts.forEach((mount, index) => pose(mount, index - position, slots.length, width));
        show(clamp(Math.round(position), 0, last));
      };
      const rest = () => {
        position = target;
        spring.velocity = 0;
        draw();
      };

      const tick = (now: number) => {
        const dt = Math.min((now - previous) / 1000, 1 / 30);
        previous = now;
        // Something else moved the page (a link, the scrollbar): it wins.
        if (Math.abs(window.scrollY - lastScroll) > 2) release();
        const time = mode === "drag" ? DRAG_TIME : mode === "glide" ? GLIDE_TIME : SCROLL_TIME;
        position = smoothDamp(position, target, spring, time, dt);
        const there = Math.abs(position - target) < 0.001 && Math.abs(spring.velocity) < 0.02;
        if (mode !== "scroll") writeScroll(dt);
        if (mode === "glide" && there && Math.abs(slack) < 1) {
          bias = target - progress();
          mode = "scroll";
        }
        if (there && mode !== "glide") {
          frame = 0;
          rest();
          return;
        }
        draw();
        frame = requestAnimationFrame(tick);
      };
      const wake = () => {
        if (frame || !visible || document.hidden) return;
        previous = performance.now();
        frame = requestAnimationFrame(tick);
      };

      const follow = () => {
        const at = clamp(progress() + bias, 0, last);
        const whole = Math.round(at);
        target = Math.abs(at - whole) < 1e-4 ? whole : at;
        if (Math.abs(target - position) > 0.0005) wake();
      };
      const settle = () => {
        if (mode !== "scroll") return;
        bias = Math.round(target) - progress();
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
        bias = position - progress();
        // After a jump the stack follows the page, not the other way round.
        if (Math.abs(bias) > 0.6) bias = 0;
        follow();
        window.clearTimeout(idle);
        idle = window.setTimeout(settle, IDLE_MS);
      };
      navigate.current = glide;

      const measure = () => {
        width = mounts[0].offsetWidth || 1;
        if (mode === "scroll") {
          target = Math.round(progress());
          bias = target - progress();
          rest();
        } else draw();
      };

      let press: { id: number; x: number; from: number; dragged: boolean } | null = null;
      const pitch = () => width * 0.65;
      const pull = (at: number) => {
        // Past either end the stack gives a little, then resists.
        const over = at < 0 ? at : at > last ? at - last : 0;
        return over ? at - over + 0.35 * Math.tanh(over / 0.7) : at;
      };
      const drop = () => {
        const momentum = clamp(spring.velocity * THROW, -0.65, 0.65);
        const thrown = Math.abs(target - position) > Math.abs(momentum) ? target : position + momentum;
        glide(Math.round(thrown));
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
          host.setPointerCapture(event.pointerId);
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
        if (event.type === "pointerup") open();
      };
      host.addEventListener("pointerup", lift, { signal });
      host.addEventListener("pointercancel", lift, { signal });

      // A sideways trackpad swipe over the stack slides it. Vertical wheel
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

      stage.addEventListener("keydown", (event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const index = clamp(shown + (event.key === "ArrowRight" ? 1 : -1), 0, last);
        stage.querySelectorAll<HTMLButtonElement>(".slide-thumb")[index].focus({ preventScroll: true });
        mode = "scroll";
        window.clearTimeout(idle);
        window.scrollTo({ top: scrollFor(index), behavior: "instant" });
        lastScroll = window.scrollY;
        bias = index - progress();
        target = index;
        rest();
      }, { signal });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          cancelAnimationFrame(frame);
          frame = 0;
        } else if (visible) wake();
      }, { signal });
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
          target = clamp(Math.round(progress()), 0, last);
          rest();
        }
      });
      watcher.observe(stage);
      measure();
      return () => {
        cleanup.abort();
        cancelAnimationFrame(frame);
        window.clearTimeout(idle);
        window.clearTimeout(swipe);
        resizer.disconnect();
        watcher.disconnect();
        mounts.forEach((mount) => mount.removeAttribute("style"));
        copies.forEach((copy) => { copy.inert = false; });
        navigate.current = () => {};
      };
    };

    const sync = () => {
      stop?.();
      stop = query.matches && last >= 0 ? start() : null;
    };
    sync();
    query.addEventListener("change", sync);
    return () => {
      query.removeEventListener("change", sync);
      stop?.();
    };
  }, [last]);

  return (
    <div ref={root} className="work-reel" style={{ "--count": titles.length } as CSSProperties}>
      <div className="reel-stage">
        <span className="companion-slot" data-companion-slot="reel" aria-hidden="true" />
        <div ref={surface} className="reel-canvas" aria-hidden="true" />
        <div className="reel-slots">{children}</div>
        <div className="slide-instruction" aria-hidden="true">
          <span>Scroll or swipe to explore</span>
          <span className="tnum">{active + 1} / {titles.length}</span>
        </div>
        <div className="reel-nav" role="group" aria-label="Browse projects">
          <button
            type="button"
            className="reel-step"
            aria-label="Previous project"
            disabled={active === 0}
            onClick={() => navigate.current(active - 1)}
          >
            <ArrowIcon direction="left" />
          </button>
          <div className="slide-index">
            {titles.map((title, index) => (
              <button
                key={title}
                type="button"
                className="slide-thumb"
                aria-label={`Show ${title}`}
                aria-current={active === index ? "true" : undefined}
                onClick={() => navigate.current(index)}
              >
                {thumbnails[index] ?? index + 1}
              </button>
            ))}
          </div>
          <span className="sr-only" aria-live="polite" aria-atomic="true">
            {titles[active]}, {active + 1} of {titles.length}
          </span>
          <button
            type="button"
            className="reel-step"
            aria-label="Next project"
            disabled={active === last}
            onClick={() => navigate.current(active + 1)}
          >
            <ArrowIcon direction="right" />
          </button>
        </div>
      </div>
    </div>
  );
}

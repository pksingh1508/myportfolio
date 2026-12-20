"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowIcon } from "../ui/Icons";
import { useReducedMotionPreference } from "../../lib/use-reduced-motion";

type CarouselImage = {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly href: string;
  readonly title: string;
  /** CSS `background-image` shown under the screenshot until it loads. */
  readonly preview?: string;
};

const SLOT_COUNT = 10;
const TURN = Math.PI * 2;
const STEP = TURN / SLOT_COUNT;
// The fan behaves as a flywheel: it idles at a steady spin, scrolling feeds a
// decaying drive, and the spin speed follows idle + drive through a critically
// damped spring, so speed and acceleration both stay continuous.
const IDLE_SPEED = 0.16; // radians/second (one turn in ~40s)
// Gentle scrolling nudges the spin and fast scrolling pushes harder, because
// each scrolled pixel counts for more the faster the page moves. The boost
// saturates softly at MAX_BOOST, and the drive is capped so a long flick
// glides out instead of pinning the top speed. The wheel is meant to feel
// heavy: it gathers speed over half a second and takes a few to settle.
const MAX_BOOST = 1.7; // radians/second
const SCROLL_IMPULSE = 0.0026; // drive per scrolled pixel, in either scroll direction
const FAST_SCROLL = 1200; // px/s of scroll at which each pixel counts double
const MAX_DRIVE = MAX_BOOST * 2;
const DRIVE_DECAY = 0.9; // per second; a scroll boost glides out over ~3s
const LAUNCH_DRIVE = 1; // the entrance's opening flick (~0.9 rad/s)
// Spring settle times in seconds: gather speed, coast back to idle, and roll
// to a soft stop when a card is hovered or focused.
const RISE = 0.5;
const FALL = 1.2;
const BRAKE = 0.38;
// Keyboard focus turns the fan until the focused card faces the reader.
const SEEK = 0.26;
// Leaving one card for an overlapping neighbour must not release the brake.
const HOVER_RELEASE_DELAY = 120;
const ENTRANCE_DELAY = 0.8;
// Once the spin is this close to idle, the loop hands over to the compositor.
const COAST_SPEED = 0.006; // radians/second away from idle
const COAST_ACCEL = 0.01; // radians/second²
// Exponential decay never quite ends; a trace of friction brings it to zero.
const DRIVE_FRICTION = 0.04; // per second
// Poses sampled round the circle for the coast; straight runs between them
// stay within about 0.1px of the true arc.
const COAST_SAMPLES = 120;

const easeOut = (progress: number) => 1 - (1 - Math.max(0, Math.min(1, progress))) ** 3;
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

type Spring = { velocity: number };

/**
 * Critically damped smoothing (Game Programming Gems 4, §1.10). `spring`
 * carries the rate of change between frames, so retiming the spring (rise,
 * fall, brake) never produces a jolt, and any frame interval is stable.
 */
function smoothDamp(current: number, target: number, spring: Spring, smoothTime: number, dt: number) {
  const omega = 2 / smoothTime;
  const k = omega * dt;
  const decay = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
  const change = current - target;
  const temp = (spring.velocity + omega * change) * dt;
  spring.velocity = (spring.velocity - omega * temp) * decay;
  return target + (change + temp) * decay;
}

/**
 * Stacking rank of a card, constant while it crosses the screen. Each card
 * lies over the one that entered after it, all the way down the fan, and only
 * the card passing the far right (off-screen) rejoins the bottom of the pile.
 * Ranking by depth instead makes neighbours swap places in plain sight.
 */
function cardRank(angle: number) {
  const travelled = (((-angle % TURN) + TURN) % TURN) / STEP;
  return 10 + Math.floor(travelled + 1e-6) % SLOT_COUNT;
}

/**
 * Shared by the server-rendered still and the animation. The still reads the
 * responsive radius from CSS; the animation passes it in measured pixels, so
 * a frame never has to resolve container units.
 */
function cardPose(angle: number, radius?: number, scale = 1) {
  const x = Math.cos(angle);
  const y = Math.sin(angle);
  const along = (unit: number) =>
    radius === undefined
      ? `calc(var(--arc-radius) * ${unit.toFixed(5)})`
      : `${(radius * unit).toFixed(3)}px`;
  return {
    // The roll follows sin(angle): level at the front, ±12.6° at the top and
    // bottom, and continuous all the way round (no flip at the far right).
    transform: `translate(-50%, -50%) translate3d(${along(x)}, ${along(y)}, 0) perspective(1100px) rotateX(${(4 * y).toFixed(3)}deg) rotateY(${(10 * x).toFixed(3)}deg) rotateZ(${(-12.6 * y).toFixed(3)}deg) scale(${scale})`,
    zIndex: cardRank(angle),
  };
}

/**
 * A circular fan entering from the right. It idles at a steady spin and
 * native scrolling drives it like a flywheel; hovering or focusing a card
 * brakes it to rest and leaving lets it pick back up from that state.
 * At idle the turn runs on the compositor (one looping animation per card)
 * with no JavaScript per frame, so a busy page cannot make it stutter. The
 * frame loop takes over from the same angle to respond to input.
 * Keyboard focus also turns the focused card to the front, so focus is never
 * on a card that sits off-screen. Slots past the first lap repeat projects,
 * so they stay clickable but leave the tab order and accessibility tree.
 */
export default function ProjectCarousel({ images }: { readonly images: readonly CarouselImage[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const phase = useRef(Math.PI);
  const entered = useRef(false);
  const reducedMotion = useReducedMotionPreference();

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    // Hand-off from the CSS fallback: the window is shown only once the
    // client owns the cards, so the still pose never flashes before the
    // entrance. Reduced motion keeps the still pose.
    const goLive = () => element.setAttribute("data-live", "");
    const cards = Array.from(element.querySelectorAll<HTMLElement>(".project-carousel-card"));
    /** The card keyboard focus is on, or -1 for pointer focus and none. */
    const keyboardCard = () => cards.findIndex(card => card.matches(":focus-visible"));
    if (reducedMotion || images.length === 0) {
      goLive();
      // The still pose steps straight to the focused card.
      const onStillFocus = () => {
        const index = keyboardCard();
        if (index < 0) return;
        phase.current = Math.PI - index * TURN / SLOT_COUNT;
        cards.forEach((card, slot) => {
          const pose = cardPose(phase.current + slot * TURN / SLOT_COUNT);
          card.style.transform = pose.transform;
          card.style.zIndex = String(pose.zIndex);
        });
      };
      element.addEventListener("focusin", onStillFocus);
      return () => element.removeEventListener("focusin", onStillFocus);
    }
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const entrance = !entered.current && window.scrollY < window.innerHeight * 0.5;
    entered.current = true;
    // Each card opens from one right-hand origin. Its direction round the
    // circle is fixed at launch, so frame timing can never flip it.
    const entranceOffsets: (number | undefined)[] = [];
    const entranceSides: number[] = [];
    // The fan opens along its radius while each card fades in; whichever
    // finishes last ends the entrance.
    const entranceEnd = ENTRANCE_DELAY + Math.max(1.9, (cards.length - 1) * 0.08 + 0.85);
    let introTime = entrance ? 0 : Infinity;
    let launched = !entrance;
    let fading = entrance;
    const zIndexes: number[] = [];
    // The responsive radius lives in CSS; an invisible probe resolves it to
    // pixels, and is read again only when it changes size.
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--arc-radius)";
    probe.setAttribute("aria-hidden", "true");
    cards[0].parentElement?.append(probe);
    let radius = probe.getBoundingClientRect().width;
    let intersecting = false;
    let hovering = finePointer.matches && cards.some(card => card.matches(":hover"));
    let focused = element.contains(document.activeElement);
    let releaseTimer = 0;
    let frame = 0;
    let lastTime = 0;
    let lastScroll = window.scrollY;
    let drive = 0;
    let speed = IDLE_SPEED;
    const spring: Spring = { velocity: 0 };
    const seekSpring: Spring = { velocity: 0 };
    let seeking = keyboardCard();
    // `away`: the loop stopped because the fan left view (or never started).
    // `resting`: the brake brought it fully to rest under a hover or focus.
    let away = true;
    let resting = false;

    const rankCards = () => {
      cards.forEach((card, index) => {
        const rank = cardRank(phase.current + index * STEP);
        if (zIndexes[index] === rank) return;
        zIndexes[index] = rank;
        card.style.zIndex = String(rank);
      });
    };

    const draw = () => {
      const age = introTime - ENTRANCE_DELAY;
      const reach = radius * (0.45 + 0.55 * easeOut(age / 1.9));
      if (age >= 0 && entranceSides.length === 0) {
        cards.forEach((_, index) => {
          entranceSides[index] = Math.sign(wrapAngle(-0.25 - phase.current - index * TURN / SLOT_COUNT)) || 1;
        });
      }
      cards.forEach((card, index) => {
        const angle = phase.current + index * TURN / SLOT_COUNT;
        const progress = easeOut((age - index * 0.08) / 0.85);
        if (progress > 0 && entranceOffsets[index] === undefined) {
          let offset = wrapAngle(-0.25 - angle);
          if (Math.sign(offset) !== entranceSides[index]) offset += entranceSides[index] * TURN;
          entranceOffsets[index] = offset;
        }
        const entryAngle = angle + (entranceOffsets[index] ?? 0) * (1 - progress);
        card.style.transform = cardPose(entryAngle, reach, 0.7 + 0.3 * progress).transform;
        if (fading) card.style.opacity = String(progress);
      });
      // Ranked by where each card is heading, so the pile is in its final
      // order from the first frame of the entrance.
      rankCards();
      // Once every card has landed, stop restyling opacity each frame.
      if (fading && introTime >= entranceEnd) {
        fading = false;
        cards.forEach(card => card.style.removeProperty("opacity"));
      }
    };

    // Hover and focus brake the spin so a card can be read or clicked, but
    // never hold the entrance: a pointer resting where the cards fly in
    // would otherwise leave them half-faded.
    const held = () => (hovering || focused) && introTime >= entranceEnd;

    const tick = (now: number) => {
      frame = 0;
      const elapsed = Math.min(Math.max((now - lastTime) / 1000, 0), 0.064);
      lastTime = now;
      introTime += elapsed;
      const scroll = window.scrollY;
      // Scrolling either way feeds the same one-way spin.
      const scrolled = Math.abs(scroll - lastScroll);
      const scrollSpeed = elapsed > 0 ? Math.min(scrolled / elapsed, 4000) : 0;
      drive = Math.min(MAX_DRIVE, drive + scrolled * SCROLL_IMPULSE * (1 + scrollSpeed / FAST_SCROLL));
      lastScroll = scroll;
      if (!launched && introTime >= ENTRANCE_DELAY) {
        drive = Math.max(drive, LAUNCH_DRIVE);
        launched = true;
      }
      drive = Math.max(0, drive * Math.exp(-DRIVE_DECAY * elapsed) - DRIVE_FRICTION * elapsed);
      const hold = held();
      if (hold && seeking >= 0) {
        const gap = wrapAngle(Math.PI - seeking * TURN / SLOT_COUNT - phase.current);
        const left = smoothDamp(-gap, 0, seekSpring, SEEK, elapsed);
        phase.current += gap + left;
        speed = 0;
        spring.velocity = 0;
        drive = 0;
        draw();
        if (Math.abs(left) < 5e-4 && Math.abs(seekSpring.velocity) < 5e-3) {
          resting = true;
          return;
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      // tanh saturates the boost softly instead of clipping it at a corner.
      const target = hold ? 0 : IDLE_SPEED + MAX_BOOST * Math.tanh(drive / MAX_BOOST);
      const smoothTime = hold ? BRAKE : target > speed ? RISE : FALL;
      speed = smoothDamp(speed, target, spring, smoothTime, elapsed);
      phase.current = (phase.current - speed * elapsed) % TURN;
      draw();
      if (hold && Math.abs(speed) < 1e-4 && Math.abs(spring.velocity) < 1e-3) {
        speed = 0;
        spring.velocity = 0;
        drive = 0;
        resting = true;
        return;
      }
      if (
        !hold && introTime >= entranceEnd && drive === 0 &&
        Math.abs(speed - IDLE_SPEED) < COAST_SPEED && Math.abs(spring.velocity) < COAST_ACCEL
      ) {
        speed = IDLE_SPEED;
        spring.velocity = 0;
        drive = 0;
        startCoast();
        return;
      }
      frame = requestAnimationFrame(tick);
    };

    const sync = () => {
      const visible = intersecting && !document.hidden;
      // Already coasting, and nothing asks for more.
      if (visible && coasting.length > 0 && !(hovering || focused)) return;
      stopCoast();
      const run = visible && !(resting && held());
      if (run && !frame) {
        // Back in view, it carries on at idle as if it kept turning while
        // away; after a brake it picks up from rest through the spring.
        if (away) {
          speed = IDLE_SPEED;
          spring.velocity = 0;
          drive = 0;
        }
        away = false;
        resting = false;
        lastTime = performance.now();
        lastScroll = window.scrollY;
        frame = requestAnimationFrame(tick);
      } else if (!run && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      if (!visible) away = true;
    };
    const onEnter = () => {
      if (!finePointer.matches) return;
      window.clearTimeout(releaseTimer);
      hovering = true;
      sync();
    };
    const onLeave = () => {
      window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(() => {
        hovering = false;
        sync();
      }, HOVER_RELEASE_DELAY);
    };
    const onFocus = () => {
      focused = true;
      seeking = keyboardCard();
      if (seeking >= 0) {
        // Carry the current spin into the turn, so it never jolts.
        if (speed !== 0) seekSpring.velocity = -speed;
        resting = false;
      }
      sync();
    };
    const onBlur = () => { focused = false; seeking = -1; sync(); };
    const onPointerChange = () => {
      window.clearTimeout(releaseTimer);
      hovering = false;
      sync();
    };
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry.isIntersecting;
      sync();
    });

    /** The coasting cards, or empty while the frame loop drives them. */
    let coasting: Animation[] = [];
    let coastPhase = 0;
    let coastStart = 0;
    let rankTimer = 0;
    const clock = () => Number(document.timeline.currentTime ?? performance.now());

    const readCoast = () => {
      phase.current = (coastPhase - IDLE_SPEED * (clock() - coastStart) / 1000) % TURN;
    };
    // While coasting, the only work left is moving a card to the bottom of
    // the pile as it passes the far right, once every few seconds.
    const scheduleRank = () => {
      const into = ((((-phase.current) % STEP) + STEP) % STEP);
      rankTimer = window.setTimeout(() => {
        readCoast();
        rankCards();
        scheduleRank();
      }, (STEP - into) / IDLE_SPEED * 1000 + 20);
    };
    const startCoast = () => {
      const keyframes = Array.from({ length: COAST_SAMPLES + 1 }, (_, sample) => ({
        transform: cardPose(-sample / COAST_SAMPLES * TURN, radius).transform,
      }));
      const duration = TURN / IDLE_SPEED * 1000;
      coastPhase = phase.current;
      coastStart = clock();
      coasting = cards.map((card, index) => {
        const travelled = ((-(coastPhase + index * STEP) % TURN) + TURN) % TURN;
        const animation = card.animate(keyframes, { duration, iterations: Infinity });
        // An explicit start time keeps the hand-over on the same angle.
        animation.startTime = coastStart - travelled / TURN * duration;
        return animation;
      });
      scheduleRank();
    };
    const stopCoast = () => {
      if (coasting.length === 0) return;
      window.clearTimeout(rankTimer);
      readCoast();
      draw();
      coasting.forEach(animation => animation.cancel());
      coasting = [];
    };
    // Native scrolling wakes the physics; the first delta counts too, since
    // lastScroll still holds the position from before it.
    const onScroll = () => {
      if (coasting.length === 0) return;
      stopCoast();
      lastTime = clock();
      frame = requestAnimationFrame(tick);
    };

    const resizer = new ResizeObserver(() => {
      const next = probe.getBoundingClientRect().width;
      if (next === radius) return;
      radius = next;
      if (coasting.length > 0) {
        stopCoast();
        startCoast();
      } else {
        draw();
      }
    });

    draw();
    goLive();
    resizer.observe(probe);
    observer.observe(element);
    window.addEventListener("scroll", onScroll, { passive: true });
    cards.forEach(card => {
      card.addEventListener("pointerenter", onEnter);
      card.addEventListener("pointerleave", onLeave);
    });
    element.addEventListener("focusin", onFocus);
    element.addEventListener("focusout", onBlur);
    finePointer.addEventListener("change", onPointerChange);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      stopCoast();
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(releaseTimer);
      observer.disconnect();
      resizer.disconnect();
      probe.remove();
      cards.forEach((card, index) => {
        card.removeEventListener("pointerenter", onEnter);
        card.removeEventListener("pointerleave", onLeave);
        const pose = cardPose(Math.PI + index * TURN / SLOT_COUNT);
        card.style.transform = pose.transform;
        card.style.zIndex = String(pose.zIndex);
        card.style.removeProperty("opacity");
      });
      element.removeEventListener("focusin", onFocus);
      element.removeEventListener("focusout", onBlur);
      finePointer.removeEventListener("change", onPointerChange);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [images, reducedMotion]);

  if (images.length === 0) return null;

  return (
    <div ref={stage} className="project-carousel" role="group" aria-label="Featured project previews">
      <div className="project-carousel-window">
        {Array.from({ length: SLOT_COUNT }, (_, index) => {
          const image = images[index % images.length];
          const repeat = index >= images.length;
          return (
            <Link className="project-carousel-card" key={index} href={image.href} scroll={false} tabIndex={repeat ? -1 : undefined} aria-hidden={repeat || undefined} aria-label={`Open the ${image.title} case study`} style={cardPose(Math.PI + index * TURN / SLOT_COUNT)}>
              <div className="project-carousel-surface" style={{ backgroundImage: image.preview }}>
                <Image src={image.src} alt="" width={image.width} height={image.height} loading="eager" fetchPriority="low" sizes="(max-width: 767px) 200px, (max-width: 1023px) 250px, (max-height: 740px) 250px, (max-height: 1000px) 340px, 431px" />
                <span className="project-carousel-caption" aria-hidden="true">
                  {image.title}
                  <ArrowIcon direction="up-right" />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

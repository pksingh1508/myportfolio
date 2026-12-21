"use client";

import { useRef } from "react";
import { smoothDamp } from "../../lib/spring";
import { gsap, markersEnabled, ScrollTrigger, useGSAP } from "./scroll";

/** Share of the viewport height at which a line of text counts as being read. */
const READ_LINE = 0.55;
/** Seconds the arrow takes to catch up with the scroll. */
const FOLLOW_TIME = 0.16;
/** A step ends this far above the node it leads to. */
const LEAD = 15;
/** Height of a step for each pixel sideways: a little flatter than 45 degrees. */
const STEEPNESS = 0.92;
/** The arrow looks this far back and ahead, so it turns through a corner. */
const TURN_REACH = 9;

type Point = { readonly x: number; readonly y: number };
/** A corner or node on the path, with the distance travelled to reach it. */
type Stop = Point & { readonly at: number };

/** Center of a node inside the track, unaffected by reveal transforms. */
function centerOf(node: HTMLElement, track: HTMLElement): Point {
  let x = node.offsetWidth / 2;
  let y = node.offsetHeight / 2;
  let element: HTMLElement | null = node;
  while (element && element !== track) {
    x += element.offsetLeft;
    y += element.offsetTop;
    element = element.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

function pathThrough(nodes: readonly Point[]): Stop[] {
  const stops: Stop[] = [];
  const add = ({ x, y }: Point) => {
    const last = stops[stops.length - 1];
    stops.push({ x, y, at: last ? last.at + Math.hypot(x - last.x, y - last.y) : 0 });
  };
  nodes.forEach((node, index) => {
    const from = nodes[index - 1];
    if (from && from.x !== node.x) {
      const end = node.y - LEAD;
      add({ x: from.x, y: end - Math.abs(node.x - from.x) * STEEPNESS });
      add({ x: node.x, y: end });
    }
    add(node);
  });
  return stops;
}

/** Straight-line lookup between the two stops around `value`. */
function along(stops: readonly Stop[], key: "at" | "y", value: number): Stop {
  const next = stops.findIndex((stop) => stop[key] >= value);
  if (next === 0) return stops[0];
  if (next < 0) return stops[stops.length - 1];
  const a = stops[next - 1];
  const b = stops[next];
  const t = (value - a[key]) / (b[key] - a[key]);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, at: a.at + (b.at - a.at) * t };
}

/**
 * The experience timeline's path (owner reference, 2026-12-21): a line steps
 * from each role in to its points and back out, and an arrow travels it with
 * the scroll, turning at every corner. The line is dashed ahead of the arrow
 * and solid behind it, nodes fill as it passes, and the point it is on takes
 * full ink. Scroll sets the target and a spring follows, so the arrow stays
 * smooth at any scroll speed and stops drawing at rest.
 *
 * Reduced motion gets the whole path, solid and still, without the arrow.
 * Without JavaScript the server-rendered nodes and a plain rail remain.
 */
export default function TimelineProgress() {
  const ref = useRef<SVGSVGElement>(null);
  const arrowRef = useRef<SVGSVGElement>(null);

  useGSAP(() => {
    const svg = ref.current;
    const arrow = arrowRef.current;
    const track = svg?.parentElement;
    if (!svg || !arrow || !track) return;
    const [ahead, behind] = Array.from(svg.querySelectorAll("path"));
    const nodes = Array.from(track.querySelectorAll<HTMLElement>(".timeline-node"));
    if (nodes.length < 2) return;

    let centers: Point[] = [];
    let stops: Stop[] = [];
    let length = 0;
    const measure = () => {
      centers = nodes.map((node) => centerOf(node, track));
      stops = pathThrough(centers);
      length = stops[stops.length - 1].at;
      const d = `M${stops.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}`;
      ahead.setAttribute("d", d);
      behind.setAttribute("d", d);
      // One dash as long as the path, then a gap that hides the rest.
      behind.style.strokeDasharray = `${length} ${length + 1}`;
    };
    const release = () => {
      delete track.dataset.path;
      behind.removeAttribute("style");
      arrow.removeAttribute("style");
      nodes.forEach((node) => {
        node.removeAttribute("data-reached");
        node.parentElement?.removeAttribute("data-active");
      });
    };

    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: reduce)", () => {
      measure();
      track.dataset.path = "still";
      nodes.forEach((node) => node.setAttribute("data-reached", ""));
      const resizer = new ResizeObserver(measure);
      resizer.observe(track);
      return () => {
        resizer.disconnect();
        release();
      };
    });

    media.add("(prefers-reduced-motion: no-preference)", () => {
      const spring = { velocity: 0 };
      let position = 0;
      let target = 0;
      let active = -1;
      let frame = 0;
      let previous = 0;

      const draw = () => {
        const here = along(stops, "at", position);
        const back = along(stops, "at", position - TURN_REACH);
        const front = along(stops, "at", position + TURN_REACH);
        const angle = Math.atan2(front.y - back.y, front.x - back.x);
        arrow.style.transform = `translate3d(${here.x}px, ${here.y}px, 0) rotate(${angle}rad)`;
        behind.style.strokeDashoffset = `${length - position}`;
        let reached = 0;
        while (reached + 1 < centers.length && centers[reached + 1].y <= here.y + 1) reached += 1;
        if (reached === active) return;
        active = reached;
        nodes.forEach((node, index) => {
          node.toggleAttribute("data-reached", index <= active);
          node.parentElement?.toggleAttribute("data-active", index === active);
        });
      };
      const tick = (now: number) => {
        const dt = Math.min((now - previous) / 1000, 1 / 30);
        previous = now;
        position = smoothDamp(position, target, spring, FOLLOW_TIME, dt);
        const settled = Math.abs(position - target) < 0.1 && Math.abs(spring.velocity) < 2;
        if (settled) snap();
        else draw();
        frame = settled ? 0 : requestAnimationFrame(tick);
      };
      const snap = () => {
        position = target;
        spring.velocity = 0;
        draw();
      };
      const aim = () => {
        const line = window.innerHeight * READ_LINE - track.getBoundingClientRect().top;
        target = along(stops, "y", line).at;
      };
      const follow = () => {
        aim();
        if (frame || target === position) return;
        previous = performance.now();
        frame = requestAnimationFrame(tick);
      };
      const place = () => {
        measure();
        aim();
        snap();
      };

      place();
      track.dataset.path = "live";
      const trigger = ScrollTrigger.create({
        trigger: track,
        start: "top bottom",
        end: "bottom top",
        onUpdate: follow,
        onToggle: follow,
        markers: markersEnabled(),
      });
      const resizer = new ResizeObserver(place);
      resizer.observe(track);
      return () => {
        cancelAnimationFrame(frame);
        resizer.disconnect();
        trigger.kill();
        release();
      };
    });
    return () => media.revert();
  });

  return (
    <>
      <svg ref={ref} className="timeline-path" width="1" height="1" aria-hidden="true">
        <path className="timeline-path-ahead" />
        <path className="timeline-path-behind" />
      </svg>
      <svg ref={arrowRef} className="timeline-arrow" viewBox="-10 -10 20 20" aria-hidden="true">
        <path d="M8 0L-6.5 6.5L-3 0L-6.5 -6.5Z" />
      </svg>
    </>
  );
}

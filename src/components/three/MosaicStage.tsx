"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useColorMode } from "../../lib/use-color-mode";
import { useReducedMotionPreference } from "../../lib/use-reduced-motion";
import { ArrowIcon, PauseIcon, PlayIcon } from "../ui/Icons";
import { LinkArrow } from "../ui/SmartLink";
import type { MosaicItem, MosaicView } from "./mosaic-view";

type MosaicStageProps = {
  readonly items: readonly (MosaicItem & {
    readonly href: string;
    readonly category: string | null;
  })[];
};

/** Time each project stays on its screen. */
const HOLD_MS = 5200;
/** The page-load entrance (CSS) plays first; Three.js would compete with it. */
const ENTRANCE_MS = 1700;

/**
 * The hero's display of blocks. The server sends a still image and a link to
 * the first project, which is all there is without JavaScript or WebGL, with
 * Save-Data, or with reduced motion. Otherwise Three.js loads once the page
 * is idle and takes over from the still in the same pose.
 *
 * The line below names the project on screen and links to it, and the ticks
 * under it choose another, so nothing depends on the canvas. Pointing at
 * either or focusing it holds the project.
 */
export default function MosaicStage({ items }: MosaicStageProps) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const view = useRef<MosaicView | null>(null);
  const mode = useColorMode();
  const latestMode = useRef(mode);
  const reducedMotion = useReducedMotionPreference();
  const covered = usePathname() !== "/";
  const [live, setLive] = useState(false);
  /** The project that should be on screen, and the one that is. */
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [onScreen, setOnScreen] = useState(true);

  useEffect(() => {
    latestMode.current = mode;
    if (mode) view.current?.setMode(mode);
  }, [mode]);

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
      setLive(false);
      setIndex(0);
      setShown(0);
    };
    const start = async () => {
      const { createMosaicView } = await import("./mosaic-view");
      if (cancelled) return;
      const created = await createMosaicView(element, {
        items,
        mode: latestMode.current ?? "light",
        onFail: drop,
        onShown: (item) => {
          if (!cancelled) setShown(item);
        },
        onPick: (item) => {
          // The link stays the one way in, so focus returns to it afterwards.
          flushSync(() => {
            setIndex(item);
            setShown(item);
          });
          link.current?.focus({ preventScroll: true });
          link.current?.click();
        },
      });
      if (cancelled) {
        created.dispose();
        return;
      }
      view.current = created;
      if (latestMode.current) created.setMode(latestMode.current);
      setLive(true);
    };
    // Without WebGL the still image simply stays.
    const begin = () => start().catch(() => {});
    const whenIdle = () => {
      // Safari has no idle callback.
      if (typeof window.requestIdleCallback !== "function") {
        begin();
        return;
      }
      const id = window.requestIdleCallback(begin, { timeout: 2000 });
      cancelIdle = () => window.cancelIdleCallback(id);
    };
    let entrance = 0;
    const load = () => {
      entrance = window.setTimeout(whenIdle, Math.max(0, ENTRANCE_MS - performance.now()));
    };
    if (document.readyState === "complete") load();
    else window.addEventListener("load", load, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", load);
      window.clearTimeout(entrance);
      cancelIdle();
      drop();
    };
  }, [items, reducedMotion]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const watcher = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!live) return;
    let current = true;
    // Skip failed pictures without ever linking to an invisible project.
    view.current?.show(index).catch(() => {
      if (current) setIndex((index + 1) % items.length);
    });
    return () => {
      current = false;
    };
  }, [live, index, items.length]);

  useEffect(() => {
    if (live) view.current?.setPaused(paused || covered);
  }, [live, paused, covered]);

  const playing = live && shown === index && !paused && !held && !covered && onScreen;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setIndex((index + 1) % items.length), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [playing, index, items.length]);

  const item = items[shown];
  return (
    <div ref={root} className="mosaic-stage" data-live={live || undefined}>
      <div className="mosaic-view" aria-hidden="true">
        <span className="companion-slot" data-companion-slot="hero" />
        {(["light", "dark"] as const).map((name) => (
          <Image
            key={name}
            className="mosaic-poster"
            data-for={name}
            src={`/images/hero/mosaic-${name}.webp`}
            width={1600}
            height={1440}
            sizes="(min-width: 1024px) 46vw, 100vw"
            alt=""
          />
        ))}
        <div ref={host} className="mosaic-host" />
      </div>
      <div
        className="mosaic-caption"
        onPointerEnter={(event) => setHeld(event.pointerType === "mouse")}
        onPointerLeave={() => setHeld(false)}
        onFocus={(event) => setHeld(event.target.matches(":focus-visible"))}
        onBlur={() => setHeld(false)}
      >
        <Link
          ref={link}
          key={item.href}
          href={item.href}
          scroll={false}
          className="mosaic-link"
          aria-label={`Open the ${item.title} case study`}
        >
          <span className="mosaic-name">{item.title}</span>
          {item.category ? <span className="mosaic-category">{item.category}</span> : null}
          <LinkArrow />
        </Link>
        {live ? (
          <div className="mosaic-controls" role="group" aria-label="Project preview">
            <div className="mosaic-steps">
              <button
                type="button"
                aria-label="Previous preview"
                onClick={() => setIndex((index + items.length - 1) % items.length)}
              >
                <ArrowIcon direction="left" />
              </button>
              <span className="tnum">{shown + 1} / {items.length}</span>
              <button
                type="button"
                aria-label="Next preview"
                onClick={() => setIndex((index + 1) % items.length)}
              >
                <ArrowIcon direction="right" />
              </button>
            </div>
            {items.map(({ title, href }, at) => (
              <button
                key={href}
                type="button"
                className="mosaic-tick"
                aria-label={`Show ${title}`}
                aria-current={at === shown || undefined}
                data-playing={(at === index && playing) || undefined}
                style={at === index ? ({ "--hold": `${HOLD_MS}ms` } as CSSProperties) : undefined}
                onClick={() => setIndex(at)}
              />
            ))}
            <button
              type="button"
              className="mosaic-pause"
              aria-label={paused ? "Play the project preview" : "Pause the project preview"}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

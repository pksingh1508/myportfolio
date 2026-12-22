"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useColorMode } from "../../lib/use-color-mode";
import { useReducedMotionPreference } from "../../lib/use-reduced-motion";
import { PauseIcon, PlayIcon } from "../ui/Icons";
import { LinkArrow } from "../ui/SmartLink";
import type { DeviceItem, DevicesView } from "./devices-view";

type DevicesStageProps = {
  readonly items: readonly (DeviceItem & { readonly href: string })[];
};

/** Time each project stays on its screen. */
const HOLD_MS = 4200;
/** The page-load entrance (CSS) plays first; Three.js would compete with it. */
const ENTRANCE_MS = 1700;

/**
 * The hero's laptop and phone. The server sends a still image and a link to
 * the first project, which is all there is without JavaScript or WebGL, with
 * Save-Data, or with reduced motion. Otherwise Three.js loads once the page
 * is idle and takes over from the still in the same pose.
 *
 * The line below names the project on screen and links to it, so nothing
 * depends on the canvas. Pointing at it or focusing it holds the project.
 */
export default function DevicesStage({ items }: DevicesStageProps) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const view = useRef<DevicesView | null>(null);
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
      const { createDevicesView } = await import("./devices-view");
      if (cancelled) return;
      const created = await createDevicesView(element, {
        items,
        mode: latestMode.current ?? "light",
        onFail: drop,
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
    // The name changes with the picture, even when that loads slowly.
    view.current?.show(index).then(() => {
      if (current) setShown(index);
    });
    return () => {
      current = false;
    };
  }, [live, index]);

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
    <div ref={root} className="devices-stage" data-live={live || undefined}>
      <div className="devices-view" aria-hidden="true">
        <span className="companion-slot" data-companion-slot="hero" />
        {(["light", "dark"] as const).map((name) => (
          <Image
            key={name}
            className="devices-poster"
            data-for={name}
            src={`/images/hero/devices-${name}.webp`}
            width={1600}
            height={1440}
            sizes="(min-width: 1024px) 46vw, 100vw"
            alt=""
          />
        ))}
        <div ref={host} className="devices-host" />
      </div>
      <p
        className="devices-caption"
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
          className="devices-link"
          aria-label={`Open the ${item.title} case study`}
        >
          <span>{item.title}</span>
          <LinkArrow />
        </Link>
        {live ? (
          <button
            type="button"
            className="devices-pause"
            aria-label={paused ? "Play the project preview" : "Pause the project preview"}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        ) : null}
      </p>
    </div>
  );
}

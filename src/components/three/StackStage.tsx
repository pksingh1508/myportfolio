"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { StackData } from "../../lib/stack-data";
import { useColorMode } from "../../lib/use-color-mode";
import type { StackState } from "./stack-layout";

const StackScene = dynamic(() => import("./StackScene"), { ssr: false });

type StackStageProps = {
  readonly data: StackData;
  readonly state: StackState;
  /** The still image is all there will be: Save-Data, no WebGL, or a crash. */
  readonly onStill: () => void;
  readonly onHover: (block: number | null) => void;
  readonly onPick: (block: number | null) => void;
};

/** Distance ahead of the viewport at which Three.js starts to download. */
const LOAD_AHEAD = "150% 0px";

/**
 * The Stack's place on the page. It holds a still image of the closed stack
 * from the server on, and swaps in the live scene once the section is near
 * and the browser is idle. The list beside it says everything it shows.
 */
export default function StackStage({ data, state, onStill, onHover, onPick }: StackStageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mode = useColorMode();
  const [phase, setPhase] = useState<"still" | "loading" | "live">("still");

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const { connection } = navigator as { connection?: { saveData?: boolean } };
    if (connection?.saveData) {
      onStill();
      return;
    }
    let cancelIdle: (() => void) | null = null;
    const load = () => setPhase("loading");
    const watcher = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        watcher.disconnect();
        // Safari has no idle callback.
        if (typeof window.requestIdleCallback === "function") {
          const id = window.requestIdleCallback(load, { timeout: 2000 });
          cancelIdle = () => window.cancelIdleCallback(id);
        } else {
          const id = window.setTimeout(load, 200);
          cancelIdle = () => window.clearTimeout(id);
        }
      },
      { rootMargin: LOAD_AHEAD },
    );
    watcher.observe(element);
    return () => {
      watcher.disconnect();
      cancelIdle?.();
    };
  }, [onStill]);

  return (
    <div ref={ref} className="stack-stage" data-live={phase === "live" || undefined} aria-hidden="true">
      {(["light", "dark"] as const).map((name) => (
        <Image
          key={name}
          className="stack-poster"
          data-for={name}
          src={`/images/stack/closed-${name}.webp`}
          width={1600}
          height={1000}
          sizes="(min-width: 1024px) 60rem, 36rem"
          alt=""
        />
      ))}
      {phase !== "still" && mode ? (
        <StackScene
          data={data}
          state={state}
          finish={mode === "dark" ? "graphite" : "porcelain"}
          onHover={onHover}
          onPick={onPick}
          onReady={() => setPhase("live")}
          onFail={() => {
            setPhase("still");
            onStill();
          }}
        />
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useRef } from "react";
import type { StackData } from "../../lib/stack-data";
import { useReducedMotionPreference } from "../../lib/use-reduced-motion";
import { CLOSED, type KeyboardState } from "./keyboard-layout";
import type { KeyboardFinish } from "./keyboard-palette";
import { createKeyboardView, type KeyboardStats, type KeyboardView } from "./keyboard-view";

type KeyboardSceneProps = {
  readonly data: StackData;
  readonly state: KeyboardState;
  readonly finish: KeyboardFinish;
  readonly onRest?: (stats: KeyboardStats) => void;
  /** The keyboard at rest is drawn and about to follow `state`. */
  readonly onReady?: () => void;
  readonly onFail?: () => void;
  readonly onHover?: (block: number | null) => void;
  readonly onPick?: (block: number | null) => void;
};

/** React's side of the keyboard: mounts the view and hands it new state. */
export default function KeyboardScene({
  data,
  state,
  finish,
  onRest,
  onReady,
  onFail,
  onHover,
  onPick,
}: KeyboardSceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<KeyboardView | null>(null);
  const reducedMotion = useReducedMotionPreference();
  // Read by the async setup, which can finish after the props have moved on.
  const latest = useRef({ state, finish, reducedMotion, onRest, onReady, onFail, onHover, onPick });

  useEffect(() => {
    latest.current = { state, finish, reducedMotion, onRest, onReady, onFail, onHover, onPick };
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    const initial = { ...latest.current };
    createKeyboardView(element, {
      data,
      state: CLOSED,
      finish: initial.finish,
      reducedMotion: initial.reducedMotion,
      onRest: (stats) => latest.current.onRest?.(stats),
      onFail: () => latest.current.onFail?.(),
      onHover: (block) => latest.current.onHover?.(block),
      onPick: (block) => latest.current.onPick?.(block),
    }).then(
      (created) => {
        if (cancelled) {
          created.dispose();
          return;
        }
        view.current = created;
        const now = latest.current;
        if (now.reducedMotion !== initial.reducedMotion) created.setReducedMotion(now.reducedMotion);
        if (now.finish !== initial.finish) created.setFinish(now.finish);
        now.onReady?.();
        // Always starts at rest, to match the still image it replaces.
        if (now.state !== CLOSED) created.setState(now.state);
      },
      () => {
        if (!cancelled) latest.current.onFail?.();
      },
    );
    return () => {
      cancelled = true;
      view.current?.dispose();
      view.current = null;
    };
  }, [data]);

  useEffect(() => view.current?.setReducedMotion(reducedMotion), [reducedMotion]);
  useEffect(() => view.current?.setFinish(finish), [finish]);
  useEffect(() => view.current?.setState(state), [state]);

  return <div ref={host} className="keyboard-scene" />;
}

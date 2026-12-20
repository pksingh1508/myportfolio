"use client";

import { useSyncExternalStore } from "react";
import type { ColorMode } from "./theme";

export const readColorMode = (): ColorMode =>
  document.documentElement.dataset.mode === "dark" ? "dark" : "light";

/** Notify whenever <html data-mode> changes, from any source. */
const subscribe = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributeFilter: ["data-mode"] });
  return () => observer.disconnect();
};
const serverMode = () => null;

/** The live color mode; null on the server and while hydrating. */
export function useColorMode(): ColorMode | null {
  return useSyncExternalStore<ColorMode | null>(subscribe, readColorMode, serverMode);
}

"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Reads `window.location.search` without a setState-in-effect cascade.
 * The server snapshot is an empty string, so hydration starts from the
 * non-client value and updates immediately afterwards.
 */
export function useWindowSearch(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
}

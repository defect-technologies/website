import { useSyncExternalStore } from "react";

/** The same conditions as the `still` variant in globals.css, less the one for a browser that runs no scripts. */
export const STILL_QUERY = "(prefers-reduced-motion: reduce), (max-height: 22rem), (max-width: 25rem) and (max-height: 26rem)";

function watchStillLayout(onChange: () => void) {
  const query = window.matchMedia(STILL_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True when the home stage is laid out down the page instead of pinned. False on the server. */
export function useStillLayout() {
  return useSyncExternalStore(
    watchStillLayout,
    () => window.matchMedia(STILL_QUERY).matches,
    () => false,
  );
}

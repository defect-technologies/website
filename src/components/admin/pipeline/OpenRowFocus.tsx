"use client";

import { useEffect, useRef } from "react";

const LAPTOP = "(min-width: 64rem)";

/**
 * Puts a just-opened business where it can be read: on a laptop the row scrolls into view if it is outside it, on a
 * phone the business is a screen of its own, which starts at its top.
 */
export default function OpenRowFocus({ id }: { id: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (window.matchMedia(LAPTOP).matches) marker.current?.parentElement?.scrollIntoView({ block: "nearest" });
    else window.scrollTo({ top: 0 });
  }, [id]);
  return <span ref={marker} hidden />;
}

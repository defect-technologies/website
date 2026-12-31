"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const REFRESH_MS = 15_000;
// A tab left open and visible re-read the database every 15 seconds all day, which kept Neon from ever sleeping. It
// refreshes only while someone has used the page in the last 10 minutes; any click, key or scroll starts it again.
const ATTENDED_MS = 10 * 60_000;
// The browser keeps a page for a short time and shows that copy at a click. A copy older than this is read again as it shows.
const KEPT_COPY_MS = 3_000;

/**
 * The smallest time seen between the server's clock when it read a page and this device's clock when the page showed.
 * It holds the difference between the two clocks, so a device with a wrong clock does not take each new page for an
 * old copy.
 */
let clockGap = Number.POSITIVE_INFINITY;

/** How long ago the server read this page, by this device's clock with the difference between the clocks taken out. */
function ageOf(renderedAt: number): number {
  const gap = Date.now() - renderedAt;
  clockGap = Math.min(clockGap, gap);
  return gap - clockGap;
}

/** Reads the page again, one time, when the browser shows a copy that it kept. `asking` is told before the page is asked for. */
function useFreshOnArrival(renderedAt: number, asking?: () => void) {
  const router = useRouter();
  const arrival = useRef(true);
  useEffect(() => {
    if (!arrival.current) return;
    arrival.current = false;
    if (ageOf(renderedAt) < KEPT_COPY_MS) return;
    asking?.();
    router.refresh();
  }, [router, renderedAt, asking]);
}

/** For a page that does not refresh by itself: brings a kept copy up to date as it shows. */
export function FreshOnArrival({ renderedAt }: { renderedAt: number }) {
  useFreshOnArrival(renderedAt);
  return null;
}

/** Re-reads the page from the server every 15 seconds (or `everyMs`) while the tab is open and in use, so it stays current. `silent` leaves out the line that says when. */
export default function LiveRefresh({ renderedAt, silent = false, everyMs = REFRESH_MS }: { renderedAt: number; silent?: boolean; everyMs?: number }) {
  const router = useRouter();
  const [now, setNow] = useState(renderedAt);
  const lastAsked = useRef(renderedAt);
  const lastUsed = useRef(renderedAt);
  useFreshOnArrival(renderedAt, () => {
    lastAsked.current = Date.now();
  });

  useEffect(() => {
    const used = () => {
      lastUsed.current = Date.now();
    };
    const events = ["pointerdown", "keydown", "scroll", "focus"] as const;
    for (const name of events) window.addEventListener(name, used, { passive: true });
    return () => {
      for (const name of events) window.removeEventListener(name, used);
    };
  }, []);

  useEffect(() => {
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (document.visibilityState !== "visible" || current - lastUsed.current > ATTENDED_MS) return;
      if (current - Math.max(renderedAt, lastAsked.current) < everyMs) return;
      lastAsked.current = current;
      router.refresh();
    }, 1000);
    return () => window.clearInterval(tick);
  }, [router, renderedAt, everyMs]);

  if (silent) return null;
  const seconds = Math.max(0, Math.round((now - renderedAt) / 1000));
  return <p className="text-ink-faint text-sm tabular-nums">Updated {seconds < 5 ? "just now" : `${seconds}s ago`}</p>;
}

"use client";

import { useRef } from "react";
import { LARGE_WORDS, STROKE_SHEET } from "@/content/openingStrokes";
import { useWelcomeOpening } from "@/hooks/useWelcomeOpening";
import { openingGateScript } from "@/lib/openingGate";

const GATE = openingGateScript([STROKE_SHEET.src, LARGE_WORDS]);

/** In the layout only while the opening plays. */
const LAYER =
  "pointer-events-none hidden group-data-[opening=painting]/hero:block group-data-[opening=settling]/hero:block group-data-[opening=landed]/hero:block absolute top-0 left-0 z-50 max-w-none origin-top-left";

/**
 * The paint that opens the page, over everything and out of the layout. It must come first inside the hero's section:
 * the script marks the element it sits in before the rest of the hero is drawn.
 */
export default function WelcomeOpening() {
  const coat = useRef<HTMLCanvasElement>(null);
  const words = useRef<HTMLCanvasElement>(null);
  useWelcomeOpening(coat, words);

  return (
    <>
      {/* React never runs a script it renders in the browser, and warns unless the type says so. */}
      <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: GATE }} />
      <canvas ref={coat} aria-hidden="true" className={LAYER} />
      <canvas ref={words} aria-hidden="true" className={LAYER} />
    </>
  );
}

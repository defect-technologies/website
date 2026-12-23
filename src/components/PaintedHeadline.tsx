"use client";

import { Fragment, useMemo, useRef, type CSSProperties } from "react";
import { TYPEFACES, paintReach, type Headline } from "@/content/headlines";
import paintings from "@/content/paintings.json";
import { useHydrated } from "@/hooks/useHydrated";
import { useHeldInk, useKnifeTransition, type DripLayers } from "@/hooks/useKnifeTransition";
import { useMotionAllowed } from "@/hooks/useMotionAllowed";
import { useSighting } from "@/hooks/useSeenOnce";

type Tag = "h1" | "h2" | "h3" | "p" | "span";

type PaintedHeadlineProps = {
  headline: Headline;
  as?: Tag;
  className?: string;
  style?: CSSProperties;
  /** Drive the knife from outside. Left out, the painting goes on the first time it scrolls into view. */
  shown?: boolean;
};

const FAMILY_CLASS = { display: "font-display", script: "font-script" } as const;

/** Paintings with a band of strokes are baked with their drips apart, so the drips can run once laid. */
function dripLayersFor(id: string): DripLayers {
  return { dry: `/paint/${id}-dry.webp`, drips: `/paint/${id}-drips.webp` };
}

/**
 * The words are real, selectable text set in the same face the painting was
 * made from. Once scripts run they turn transparent and the painting, which
 * overhangs the text by its paint reach, is what you see. If no painting has
 * started after a moment, the ink comes back.
 */
export default function PaintedHeadline({ headline, as: Element = "p", className = "", style, shown }: PaintedHeadlineProps) {
  const root = useRef<HTMLElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const surface = useRef<HTMLCanvasElement>(null);
  const ready = useHydrated();
  const animate = useMotionAllowed();
  const sighting = useSighting(root, shown === undefined);
  const face = TYPEFACES[headline.typeface];
  const size = paintings[headline.id as keyof typeof paintings];
  const reach = paintReach(headline);
  /** Every page's first painting is its title, so only that one is fetched ahead of the rest. */
  const opensPage = Element === "h1";

  const drips = useMemo(() => (headline.band ? dripLayersFor(headline.id) : undefined), [headline]);

  useHeldInk(root, sighting === "away");
  useKnifeTransition(shown ?? sighting === "seen", image, surface, { ready, animate, drips });

  return (
    <Element
      ref={root as never}
      data-held={shown === false ? "" : undefined}
      className={`painted-text relative inline-block w-fit max-w-none whitespace-pre text-left ${FAMILY_CLASS[headline.typeface]} ${className}`}
      style={{ fontWeight: face.weight, lineHeight: face.lineHeight, fontOpticalSizing: "none", "--ink": headline.ink, ...style } as CSSProperties}
    >
      {headline.lines.map((line, index) => (
        <Fragment key={line}>
          {index > 0 && <br />}
          {line}
        </Fragment>
      ))}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{ inset: `-${reach.top}em -${reach.x}em -${reach.bottom}em` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into a canvas by the knife, so it must be the original file */}
        <img
          ref={image}
          src={`/paint/${headline.id}.webp`}
          width={size?.width}
          height={size?.height}
          alt=""
          decoding="async"
          loading={opensPage ? "eager" : "lazy"}
          fetchPriority={opensPage ? "high" : "low"}
          className="block size-full opacity-0"
        />
        <canvas ref={surface} className="absolute inset-0 size-full" />
      </span>
    </Element>
  );
}

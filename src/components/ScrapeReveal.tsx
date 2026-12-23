"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import { useHydrated } from "@/hooks/useHydrated";
import { useMotionAllowed } from "@/hooks/useMotionAllowed";
import { useSeenOnce } from "@/hooks/useSeenOnce";
import { fitToDisplay, pointIn } from "@/paint/canvas";
import { KnifePass, play, scrapeAlong, type Point } from "@/paint/knifePass";

type ScrapeRevealProps = {
  painted: string;
  revealed: string;
  width: number;
  height: number;
  alt: string;
  className?: string;
};

const SCRAPER_WIDTH = 46;

function loadedImage(source: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = source;
  return image.decode().then(() => image);
}

/** Paints the canvas back, with the knife when motion is allowed. */
async function layPainting(canvas: HTMLCanvasElement, painting: HTMLImageElement, animate: boolean) {
  const context = fitToDisplay(canvas);
  if (!animate) return context?.drawImage(painting, 0, 0, canvas.width, canvas.height);
  await play(new KnifePass(canvas, "lay", painting, -0.5)).done;
  context?.drawImage(painting, 0, 0, canvas.width, canvas.height);
}

/**
 * A palette knife painting laid over the real thing. Drag across it to scrape
 * the paint off and see what is underneath.
 */
export default function ScrapeReveal({ painted, revealed, width, height, alt, className = "" }: ScrapeRevealProps) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const painting = useRef<HTMLImageElement | null>(null);
  const last = useRef<Point | null>(null);
  const ready = useHydrated();
  const animate = useMotionAllowed();
  const seen = useSeenOnce(frame, ready);

  useEffect(() => {
    const surface = canvas.current;
    if (!seen || !surface) return;
    let cancelled = false;
    void loadedImage(painted).then((image) => {
      if (cancelled) return;
      painting.current = image;
      void layPainting(surface, image, animate);
    });
    return () => {
      cancelled = true;
    };
  }, [seen, painted, animate]);

  const startScrape = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!painting.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = pointIn(event.currentTarget, event.clientX, event.clientY);
  };

  const scrape = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const surface = event.currentTarget;
    const point = pointIn(surface, event.clientX, event.clientY);
    scrapeAlong(surface, last.current, point, SCRAPER_WIDTH * (surface.width / surface.clientWidth));
    last.current = point;
  };

  const stopScrape = () => {
    last.current = null;
  };

  return (
    <div ref={frame} className={`relative w-full overflow-hidden rounded-2xl shadow-lifted ${className}`} style={{ aspectRatio: `${width} / ${height}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- sized by its frame, and the painting above it must line up pixel for pixel */}
      <img src={revealed} alt={alt} width={width} height={height} loading="lazy" className="block size-full object-cover" />
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="cursor-knife absolute inset-0 size-full touch-pan-y"
        onPointerDown={startScrape}
        onPointerMove={scrape}
        onPointerUp={stopScrape}
        onPointerCancel={stopScrape}
      />
    </div>
  );
}

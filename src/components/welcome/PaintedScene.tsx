"use client";

import { useRef, type CSSProperties, type Ref } from "react";
import type { IncludedKind } from "@/content/welcome";
import { useHydrated } from "@/hooks/useHydrated";
import { useKnifeTransition } from "@/hooks/useKnifeTransition";
import { useMotionAllowed } from "@/hooks/useMotionAllowed";
import { useSighting } from "@/hooks/useSeenOnce";
import { SCENES, type SceneLayer } from "./sceneLayers";

const FILL = "absolute inset-0 size-full";

type PaintingProps = { source: string; className?: string; style?: CSSProperties; ref?: Ref<HTMLImageElement> };

function Painting({ source, className = "", style, ref }: PaintingProps) {
  // eslint-disable-next-line @next/next/no-img-element -- drawn into a canvas by the knife, so it must be the original file
  return <img ref={ref} src={source} alt="" loading="lazy" decoding="async" className={`${FILL} ${className}`} style={style} />;
}

/** Hidden only once scripts run and motion is welcome. The knife then shows it by setting the opacity itself. */
function KnifeLayer({ source, shown }: { source: string; shown: boolean }) {
  const image = useRef<HTMLImageElement>(null);
  const surface = useRef<HTMLCanvasElement>(null);
  const ready = useHydrated();
  const animate = useMotionAllowed();
  useKnifeTransition(shown || !animate, image, surface, { ready, animate });
  return (
    <>
      <Painting ref={image} source={source} className={animate ? "opacity-0" : ""} />
      <canvas ref={surface} className={FILL} />
    </>
  );
}

function placed(move: SceneLayer["move"], waiting: boolean): CSSProperties | undefined {
  if (!move) return undefined;
  return waiting ? move.from : { transition: move.transition };
}

function MovingLayer({ source, layer, waiting }: { source: string; layer: SceneLayer; waiting: boolean }) {
  return (
    <div className={FILL} style={{ ...layer.rest, ...placed(layer.move, waiting) }}>
      <Painting source={source} style={{ transformOrigin: layer.rest?.transformOrigin, ...placed(layer.sway, waiting) }} />
    </div>
  );
}

/**
 * A painting in layers. It is finished in the page's HTML. Where motion is welcome, it goes back to its first moment
 * while it is still off screen and plays once when the reader reaches it.
 */
export default function PaintedScene({ kind }: { kind: IncludedKind }) {
  const root = useRef<HTMLDivElement>(null);
  const animate = useMotionAllowed();
  const sighting = useSighting(root, animate);
  const waiting = animate && sighting === "away";
  const { width, height, layers } = SCENES[kind];
  return (
    <div ref={root} aria-hidden="true" className="pointer-events-none relative w-full scale-104 select-none" style={{ aspectRatio: `${width} / ${height}` }}>
      {layers.map((layer, index) => {
        const source = `/paint/welcome/${kind}-${layer.name}.webp`;
        if (layer.knife) return <KnifeLayer key={index} source={source} shown={sighting === "seen"} />;
        return <MovingLayer key={index} source={source} layer={layer} waiting={waiting} />;
      })}
    </div>
  );
}

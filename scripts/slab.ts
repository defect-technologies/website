import { fractalNoise2, valueNoise2 } from "../src/paint/engine/random";
import { createField, sampleFieldBilinear, smoothstep, type Field } from "../src/paint/engine/raster";

const STROKES = 5;
const OVERLAP = 0.62;

/** How far a stroke's end falls short of the slab's side: the stroke's own reach, then the streaks a drying knife leaves. */
function endShortfall(stroke: number, y: number, side: number, width: number, seed: number): number {
  const reach = valueNoise2(stroke * 7.3, side * 11.1, seed) * 0.06;
  const slant = fractalNoise2(y / 70, side * 9.4 + stroke, seed + 5, 2) * 0.025;
  const dryness = smoothstep(0.45, 0.8, valueNoise2(y / 34, side * 3.3 + stroke, seed + 7));
  const streaks = valueNoise2(y / 3.2, side * 5.7 + stroke, seed + 3) * dryness * 0.045;
  return (reach + slant + streaks) * width;
}

type Slab = { width: number; height: number; seed: number; marginX: number; marginY: number };

function strokeCover(slab: Slab, stroke: number, x: number, y: number): number {
  const { width, height, seed, marginX, marginY } = slab;
  const pitch = (height - 2 * marginY) / STROKES;
  const lean = (valueNoise2(stroke * 3.1, 2.5, seed) - 0.5) * 0.035;
  const centre = marginY + (stroke + 0.5) * pitch + (x - width / 2) * lean;
  const edge = (fractalNoise2(x / 60, y / 14, seed + stroke, 3) - 0.5) * 14;
  const across = pitch * OVERLAP - Math.abs(y - centre) + edge;
  const along = Math.min(x - marginX - endShortfall(stroke, y, 0, width, seed), width - marginX - endShortfall(stroke, y, 1, width, seed) - x);
  return smoothstep(-0.8, 0.8, Math.min(across, along));
}

/** A slab of paint spread in a few level strokes, so its ends are ragged the way a palette knife leaves them. */
export function slabCoverage(width: number, height: number, seed: number): Field {
  const slab = { width, height, seed, marginX: width * 0.012, marginY: height * 0.075 };
  const field = createField(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let cover = 0;
      for (let stroke = 0; stroke < STROKES && cover < 1; stroke++) cover = Math.max(cover, strokeCover(slab, stroke, x, y));
      field.data[y * width + x] = cover;
    }
  }
  return field;
}

/** Nudges a cut-out's outline by a few pixels, so it ends like paint and not like scissors. */
export function roughened(coverage: Field, seed: number, reach = 7): Field {
  const { width, height } = coverage;
  const field = createField(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (fractalNoise2(x / 11, y / 11, seed, 3) - 0.5) * 2 * reach;
      const dy = (fractalNoise2(x / 11, y / 11, seed + 17, 3) - 0.5) * 2 * reach;
      field.data[y * width + x] = sampleFieldBilinear(coverage, x + dx, y + dy);
    }
  }
  return field;
}

import { OPENING_STROKES, STROKE_SHEET } from "@/content/openingStrokes";
import { clamp01, progressOf, type Box } from "@/lib/openingShape";

const STROKE_MS = 400;
const STROKE_STAGGER_MS = 100;
export const COAT_LAID_MS = STROKE_STAGGER_MS * (OPENING_STROKES.length - 1) + STROKE_MS;

const SWIPES = 3;
const SWIPE_MS = 260;
const SWIPE_STAGGER_MS = 170;
export const COAT_SCRAPED_MS = SWIPE_STAGGER_MS * (SWIPES - 1) + SWIPE_MS;

/** The blade is drawn as many thin lanes, so its edge breaks up like dragged paint. */
const LANES = 130;
/** How far apart the lanes' ends may be, as a share of the way across. */
const RAGGEDNESS = 0.09;
const STROKE_TILT = -0.035;
const STROKE_OVERLAP = 1.36;
const STROKE_OVERSCAN = 1.14;
const SWIPE_OVERLAP = 1.12;
/** The roll of paint the knife pushes, as a share of the stroke's height. */
const ROLL = 0.16;
const UNDERCOAT = OPENING_STROKES[2].paint;

interface Lane {
  /** How far this part of the blade runs behind the furthest part. */
  lag: number;
  /** How much of the paint it takes off; the rest is left as a thin streak until the end. */
  bite: number;
}

/** Values from 0 to 1 that drift smoothly, with `bumps` random turns along the way. */
function drift(bumps: number): (t: number) => number {
  const turns = Array.from({ length: bumps + 2 }, () => Math.random());
  return (t) => {
    const at = t * bumps;
    const index = Math.floor(at);
    return turns[index] + (turns[index + 1] - turns[index]) * easeInOut(at - index);
  };
}

function laneSet(): Lane[] {
  const [bend, wobble, bristle, streak] = [2, 9, 34, 26].map(drift);
  return Array.from({ length: LANES }, (_, row) => {
    const t = row / LANES;
    return { lag: (bend(t) * 0.6 + wobble(t) * 0.28 + bristle(t) * 0.12) * RAGGEDNESS, bite: streak(t) > 0.8 ? 0.35 : 1 };
  });
}

const easeInOut = (t: number) => t * t * (3 - 2 * t);

/** One pull of the knife across `box`. The context is flipped for a pull from the right, so `front` always grows rightwards. */
function pullFrom(context: CanvasRenderingContext2D, box: Box, fromRight: boolean, draw: () => void) {
  context.save();
  context.translate(box.left + (fromRight ? box.width : 0), box.top);
  if (fromRight) context.scale(-1, 1);
  draw();
  context.restore();
}

/** Runs from nothing to past the far side, so every lane finishes. */
function frontOf(lane: Lane, progress: number, width: number, roll: number) {
  return progress <= 0 ? 0 : Math.max(0, progress * (1 + RAGGEDNESS) - lane.lag) * width + roll * progress;
}

/** The thick roll of paint in front of the blade, with its front at zero: lit along its crest, dark where it meets the canvas. */
function rollShading(context: CanvasRenderingContext2D, width: number): CanvasGradient {
  const light = context.createLinearGradient(-width, 0, width * 0.35, 0);
  light.addColorStop(0, "rgb(0 0 0 / 0)");
  light.addColorStop(0.3, "rgb(60 20 8 / 0.26)");
  light.addColorStop(0.5, "rgb(255 244 224 / 0.42)");
  light.addColorStop(0.66, "rgb(255 244 224 / 0.06)");
  light.addColorStop(0.74, "rgb(50 16 6 / 0.36)");
  light.addColorStop(1, "rgb(50 16 6 / 0)");
  return light;
}

function shadeRoll(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  context.translate(x, y);
  context.fillRect(-width, 0, width * 1.35, height);
  context.translate(-x, -y);
}

/** The paint that opens the welcome page: broad strokes laid edge to edge, later scraped off part of the canvas. */
export class OpeningCoat {
  private readonly context: CanvasRenderingContext2D | null;
  private readonly strokeLanes = OPENING_STROKES.map(laneSet);
  private readonly swipeLanes = Array.from({ length: SWIPES }, laneSet);
  private finished: HTMLCanvasElement | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sheet: CanvasImageSource,
  ) {
    this.context = canvas.getContext("2d");
  }

  /** The coat as it stands `elapsed` milliseconds after the first stroke lands. */
  lay(elapsed: number): void {
    const { context, canvas } = this;
    if (!context || this.finished) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    OPENING_STROKES.forEach((_, index) => this.layStroke(context, index, easeInOut(progressOf(elapsed, index * STROKE_STAGGER_MS, STROKE_MS))));
    if (elapsed >= COAT_LAID_MS) this.finished = this.finishedCopy(context);
  }

  /** The finished coat with `region`, in canvas pixels, scraped as far as it is after `elapsed` milliseconds. */
  scrape(elapsed: number, region: Box): void {
    const { context, canvas, finished } = this;
    if (!context || !finished) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(finished, 0, 0);
    const streaksGone = progressOf(elapsed, COAT_SCRAPED_MS * 0.6, COAT_SCRAPED_MS * 0.4);
    this.swipeLanes.forEach((lanes, index) => {
      const progress = easeInOut(progressOf(elapsed, index * SWIPE_STAGGER_MS, SWIPE_MS));
      if (progress > 0) this.swipe(context, finished, region, { index, lanes, progress, streaksGone });
    });
  }

  private layStroke(context: CanvasRenderingContext2D, index: number, progress: number) {
    if (progress <= 0) return;
    const { width, height } = this.canvas;
    const { place, from } = OPENING_STROKES[index];
    const pitch = height / OPENING_STROKES.length;
    const paintHeight = pitch * STROKE_OVERLAP + width * Math.abs(STROKE_TILT);
    const strokeHeight = (paintHeight * STROKE_SHEET.rowHeight) / STROKE_SHEET.bladeWidth;
    const box = { left: (-width * STROKE_OVERSCAN) / 2, top: -strokeHeight / 2, width: width * STROKE_OVERSCAN, height: strokeHeight };
    const roll = strokeHeight * ROLL;
    const laneHeight = strokeHeight / LANES;

    context.save();
    context.translate(width / 2, (place + 0.5) * pitch);
    context.rotate(STROKE_TILT);
    context.beginPath();
    this.strokeLanes[index].forEach((lane, row) => {
      const front = frontOf(lane, progress, box.width, roll);
      context.rect(from === "left" ? box.left : -box.left - front, box.top + row * laneHeight, front, laneHeight + 0.6);
    });
    context.clip();
    context.drawImage(this.sheet, 0, index * STROKE_SHEET.rowHeight, STROKE_SHEET.width, STROKE_SHEET.rowHeight, box.left, box.top, box.width, box.height);
    const inset = (strokeHeight - paintHeight) / 2;
    context.beginPath();
    context.rect(box.left, box.top + inset, box.width, paintHeight);
    context.clip();
    pullFrom(context, box, from === "right", () => {
      context.fillStyle = rollShading(context, roll);
      this.strokeLanes[index].forEach((lane, row) => shadeRoll(context, frontOf(lane, progress, box.width, roll) - roll * 0.35, row * laneHeight, roll, laneHeight + 0.6));
    });
    context.restore();
  }

  private swipe(context: CanvasRenderingContext2D, paint: HTMLCanvasElement, region: Box, swipe: { index: number; lanes: Lane[]; progress: number; streaksGone: number }) {
    const pitch = region.height / SWIPES;
    const height = pitch * SWIPE_OVERLAP;
    const box = { left: region.left, top: region.top + swipe.index * pitch - (height - pitch) / 2, width: region.width, height };
    const roll = height * ROLL;
    const laneHeight = height / LANES;
    const fromRight = swipe.index % 2 === 1;
    pullFrom(context, box, fromRight, () => {
      const gathered = roll * clamp01(swipe.progress * 4);
      context.fillStyle = "#000";
      context.globalCompositeOperation = "destination-out";
      swipe.lanes.forEach((lane, row) => {
        context.globalAlpha = lane.bite + (1 - lane.bite) * swipe.streaksGone;
        context.fillRect(-1, row * laneHeight, frontOf(lane, swipe.progress, box.width, roll) + 1, laneHeight + 1);
      });
      context.globalCompositeOperation = "source-over";
      context.globalAlpha = 1;
      context.fillStyle = rollShading(context, gathered);
      swipe.lanes.forEach((lane, row) => {
        const front = frontOf(lane, swipe.progress, box.width, roll);
        const top = row * laneHeight;
        // The roll is the paint just scraped, squeezed into a narrow ridge.
        const sourceLeft = fromRight ? box.left + box.width - Math.min(front, box.width) : Math.min(box.left + front, box.left + box.width) - 1;
        context.drawImage(paint, clampTo(sourceLeft, paint.width - 1), clampTo(box.top + top, paint.height - laneHeight), 1, laneHeight, front - gathered, top, gathered * 1.05, laneHeight + 0.6);
        shadeRoll(context, front, top, gathered, laneHeight + 0.6);
      });
    });
  }

  private finishedCopy(context: CanvasRenderingContext2D): HTMLCanvasElement {
    const { canvas } = this;
    // However the strokes fell, nothing underneath shows between them.
    context.save();
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = UNDERCOAT;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.restore();
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext("2d")?.drawImage(canvas, 0, 0);
    return copy;
  }
}

function clampTo(value: number, most: number): number {
  return Math.min(Math.max(0, value), Math.max(0, most));
}

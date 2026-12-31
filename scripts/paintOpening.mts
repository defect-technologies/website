/**
 * Bakes the paint that opens the welcome page: the broad knife strokes, laid
 * with the same knife a visitor uses on the home page, and the headline large
 * enough to fill a screen.
 *
 *   npx tsx scripts/paintOpening.mts
 *
 * Each stroke gets its own row of one transparent sheet, so the page can lay
 * them over each other one at a time.
 */
import { chromium } from "playwright";
import sharp from "sharp";
import { TYPEFACES, WELCOME, paintReach } from "../src/content/headlines";
import { LARGE_WORDS, OPENING_STROKES, STROKE_SHEET } from "../src/content/openingStrokes";
import { hexToRgb } from "../src/paint/engine/color";
import { createField, imageToRgba } from "../src/paint/engine/raster";
import { KnifeBrush } from "../src/paint/knifeBrush";
import { paintLetters } from "./letterPainter";

/** Coarser than a visitor's knife, because this one is ten times as wide. */
const TEXTURE_SCALE = 2.2;
const STEP = 40;
const OVERRUN = 260;
/** Paint this solid is baked fully solid, so nothing under the finished coat shows through. */
const SOLID = 246;
/** The shadow a stroke's lower edge throws on the paint below it. */
const SHADOW = { depth: 16, strength: 0.34 };
const WORDS_FONT_SIZE = 480;

class Pixels {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}
Object.assign(globalThis, { ImageData: Pixels });

/** The two canvas calls the knife makes, on plain memory. */
function memoryCanvas(width: number, height: number) {
  const pixels = new Pixels(width, height);
  const copyRow = (tile: Pixels, left: number, top: number, row: number, write: boolean) => {
    if (top + row >= height) return;
    const length = Math.min(tile.width, width - left) * 4;
    const there = ((top + row) * width + left) * 4;
    const here = row * tile.width * 4;
    if (write) pixels.data.set(tile.data.subarray(here, here + length), there);
    else tile.data.set(pixels.data.subarray(there, there + length), here);
  };
  const canvas = { width, height };
  const context = {
    canvas,
    getImageData(left: number, top: number, w: number, h: number) {
      const tile = new Pixels(w, h);
      for (let row = 0; row < h; row++) copyRow(tile, left, top, row, false);
      return tile;
    },
    putImageData(tile: Pixels, left: number, top: number) {
      for (let row = 0; row < tile.height; row++) copyRow(tile, left, top, row, true);
    },
  };
  return { pixels, canvas: Object.assign(canvas, { getContext: () => context }) as unknown as HTMLCanvasElement };
}

function paintRow({ paint, trace, seed, from }: (typeof OPENING_STROKES)[number]): Buffer {
  const { width, rowHeight, bladeWidth } = STROKE_SHEET;
  const { pixels, canvas } = memoryCanvas(width, rowHeight);
  const path = Array.from({ length: Math.ceil((width + 2 * OVERRUN) / STEP) + 1 }, (_, i) => {
    const x = i * STEP - OVERRUN;
    return { x: from === "left" ? x : width - x, y: rowHeight / 2 + Math.sin(i / 7 + seed) * 5 };
  });
  const load = { paint, seed, traceMix: 0.55, tilt: 0.1, ridgeSide: 1, reach: width * 4 };
  const brush = new KnifeBrush(canvas, [paint, trace], bladeWidth / TEXTURE_SCALE, TEXTURE_SCALE, path[0], load);
  brush.drag(path.slice(1));
  for (let i = 3; i < pixels.data.length; i += 4) if (pixels.data[i] >= SOLID) pixels.data[i] = 255;
  for (let x = 0; x < width; x++) castShadow(pixels, x);
  return Buffer.from(pixels.data.buffer);
}

function castShadow({ data, width, height }: Pixels, x: number) {
  let edge = height - 1;
  while (edge > 0 && data[(edge * width + x) * 4 + 3] < 255) edge--;
  for (let y = edge + 1; y < Math.min(height, edge + 1 + SHADOW.depth); y++) {
    const shade = SHADOW.strength * (1 - (y - edge) / SHADOW.depth) ** 2 * 255;
    if (data[(y * width + x) * 4 + 3] < shade) data.set([40, 16, 8, shade], (y * width + x) * 4);
  }
}

async function letteringCoverage() {
  const face = TYPEFACES[WELCOME.typeface];
  const reach = paintReach(WELCOME);
  const family = face.family.replace(" ", "+");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 2400, height: 1400 } });
    await page.setContent(
      `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${family}:opsz,wght@10..72,100..900&display=block">
<body style="margin:0"><div id="text" style="display:inline-block;white-space:pre;font:${face.weight} ${WORDS_FONT_SIZE}px/${face.lineHeight} '${face.family}';font-optical-sizing:none;padding:${reach.top}em ${reach.x}em ${reach.bottom}em">${WELCOME.lines.join("<br>")}</div>`,
      { waitUntil: "networkidle" },
    );
    await page.evaluate(() => document.fonts.ready);
    const shot = await page.locator("#text").screenshot({ omitBackground: true });
    const { data, info } = await sharp(shot).extractChannel("alpha").raw().toBuffer({ resolveWithObject: true });
    const coverage = createField(info.width, info.height);
    data.forEach((alpha, i) => (coverage.data[i] = alpha / 255));
    return coverage;
  } finally {
    await browser.close();
  }
}

async function paintWords(): Promise<{ rgba: Buffer; width: number; height: number }> {
  const coverage = await letteringCoverage();
  const { color, alpha } = paintLetters(coverage, hexToRgb(WELCOME.ink), WELCOME.seed);
  const rgba = Buffer.from(imageToRgba(color));
  alpha.data.forEach((value, i) => (rgba[i * 4 + 3] = Math.round(Math.min(1, value) * 255)));
  return { rgba, width: coverage.width, height: coverage.height };
}

async function write(src: string, rgba: Buffer, width: number, height: number) {
  const info = await sharp(rgba, { raw: { width, height, channels: 4 } }).webp({ quality: 80, alphaQuality: 85, effort: 6 }).toFile(`public${src}`);
  console.log(`${src} ${info.width}x${info.height} ${Math.round(info.size / 1024)} KB`);
}

await write(STROKE_SHEET.src, Buffer.concat(OPENING_STROKES.map(paintRow)), STROKE_SHEET.width, STROKE_SHEET.rowHeight * OPENING_STROKES.length);
const words = await paintWords();
await write(LARGE_WORDS, words.rgba, words.width, words.height);

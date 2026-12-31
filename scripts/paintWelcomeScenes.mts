/**
 * Bakes the five painted scenes under "What you get" on the welcome page.
 *
 *   npx tsx scripts/paintWelcomeScenes.mts                  paint all five
 *   npx tsx scripts/paintWelcomeScenes.mts website report   paint only these
 *
 * Each scene is drawn flat as SVG, then every layer is painted by the same
 * knife engine as the home page's website. Layers share their scene's size, so
 * the page stacks them without measuring anything.
 */
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import sharp from "sharp";
import { hexToRgb } from "../src/paint/engine/color";
import { defaultKnifeSettings, renderKnife, type KnifeSettings } from "../src/paint/engine/knife";
import { createField, createImage, imageToRgba, type Field, type RgbImage } from "../src/paint/engine/raster";
import { roughened, slabCoverage } from "./slab";
import { EDITOR } from "./welcomeScenes/editor";
import { HOSTING } from "./welcomeScenes/hosting";
import { REPORT } from "./welcomeScenes/report";
import type { Scene, SceneLayer } from "./welcomeScenes/scene";
import { UPDATES } from "./welcomeScenes/updates";
import { WEBSITE } from "./welcomeScenes/website";

const SCENES = [WEBSITE, HOSTING, UPDATES, EDITOR, REPORT];
const OUT_DIR = "public/paint/welcome";
const FONTS_CSS = "https://fonts.googleapis.com/css2?family=Bagel+Fat+One&family=Big+Shoulders:wght@900&display=block";

const SCENE_KNIFE: Partial<KnifeSettings> = {
  strokeSize: 0.02,
  detail: 0.75,
  colorBoost: 1.55,
  coolShadows: 0.25,
  hueJitter: 0.18,
  margin: 0,
  dissolve: 0,
  haloAmount: 0,
  drips: 0,
  splatter: 0,
  largestHoleShare: 0,
};

async function drawFlat(page: Page, { width, height }: Scene, { svg }: SceneLayer) {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<!doctype html><link rel="stylesheet" href="${FONTS_CSS}"><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="display:block">${svg}</svg></body>`,
    { waitUntil: "networkidle" },
  );
  await page.evaluate(() => document.fonts.ready);
  return sharp(await page.screenshot({ omitBackground: true })).ensureAlpha().raw().toBuffer();
}

/** The drawing over its layer's own paint, so no other colour bleeds in at the cut-out's edge. */
function overGround(rgba: Buffer, { width, height }: Scene, ground: string): { image: RgbImage; coverage: Field } {
  const paint = hexToRgb(ground);
  const image = createImage(width, height);
  const coverage = createField(width, height);
  for (let p = 0; p < width * height; p++) {
    const alpha = rgba[p * 4 + 3] / 255;
    coverage.data[p] = alpha;
    for (let c = 0; c < 3; c++) image.data[p * 3 + c] = paint[c] * (1 - alpha) + (rgba[p * 4 + c] / 255) * alpha;
  }
  return { image, coverage };
}

function layerAlpha(coverage: Field, scene: Scene, layer: SceneLayer): Field {
  const alpha = roughened(coverage, scene.seed);
  if (!layer.slab) return alpha;
  const slab = slabCoverage(scene.width, scene.height, scene.seed);
  for (let p = 0; p < alpha.data.length; p++) alpha.data[p] = Math.max(alpha.data[p], slab.data[p]);
  return alpha;
}

async function paintLayer(page: Page, scene: Scene, layer: SceneLayer) {
  const { width, height, seed } = scene;
  const { image, coverage } = overGround(await drawFlat(page, scene, layer), scene, layer.ground);
  const painted = renderKnife(image, createField(width, height, 1), { ...defaultKnifeSettings, ...SCENE_KNIFE, canvas: hexToRgb(layer.ground), seed });
  const rgba = imageToRgba(painted);
  const alpha = layerAlpha(coverage, scene, layer);
  for (let p = 0; p < alpha.data.length; p++) rgba[p * 4 + 3] = Math.round(alpha.data[p] * 255);
  await sharp(Buffer.from(rgba.buffer), { raw: { width, height, channels: 4 } })
    .webp({ quality: 86, alphaQuality: 90 })
    .toFile(`${OUT_DIR}/${scene.id}-${layer.name}.webp`);
}

const only = process.argv.slice(2);
await mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const scene of SCENES.filter(({ id }) => only.length === 0 || only.includes(id))) {
    for (const layer of scene.layers) await paintLayer(page, scene, layer);
    console.log(scene.id);
  }
} finally {
  await browser.close();
}

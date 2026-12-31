import { boxBetween, boxWithin, coatDensity, coatOutline, coverBox, largeWordsBox, progressOf, settleEase, transformBetween, type Box } from "@/lib/openingShape";
import type { OpeningPhase } from "@/lib/openingGate";
import { KnifePass, type Animation } from "./knifePass";
import { COAT_SCRAPED_MS, OpeningCoat } from "./openingCoat";

const WORDS_AT = 260;
const SETTLE_AT = 1330;
const SETTLE_MS = 620;
/** How far the headline has to have travelled to be clear of the words beneath it. */
const CLEAR_OF_COPY = 0.95;
/** The knife starts on the coat just before it has quite come to rest. */
const SCRAPE_AT = 1800;
export const OPENING_MS = SCRAPE_AT + COAT_SCRAPED_MS;

const TORN_BY = 26;
/** Matches the browser window's rounded corners. */
const WINDOW_RADIUS = 16;

export interface OpeningScene {
  hero: HTMLElement;
  coat: HTMLCanvasElement;
  words: HTMLCanvasElement;
  /** Where the headline's own painting sits, and the page area of the browser window. */
  headline: HTMLImageElement;
  sitePage: HTMLElement;
}

export interface OpeningPaint {
  strokes: HTMLImageElement;
  lettering: HTMLImageElement;
}

function boxOnPage(element: HTMLElement): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left: left + window.scrollX, top: top + window.scrollY, width, height };
}

function layOut(element: HTMLElement, box: Box) {
  Object.assign(element.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
}

/** No larger than the lettering itself, which has nothing more to show on a larger canvas. */
function sizeForLettering(canvas: HTMLCanvasElement, box: Box, lettering: HTMLImageElement) {
  canvas.width = Math.min(lettering.naturalWidth, Math.round(box.width * Math.min(window.devicePixelRatio || 1, 2)));
  canvas.height = Math.round((canvas.width * box.height) / box.width);
}

/**
 * The whole opening, computed from the time since it started: paint is knifed over the screen, the headline over the
 * paint, then the paint draws back into the browser window as the headline goes to its place, and the knife takes the
 * paint off the owner's new website.
 */
export class WelcomeOpening implements Animation {
  private readonly started = performance.now();
  private readonly screen: Box = { left: 0, top: 0, width: document.documentElement.clientWidth, height: window.innerHeight };
  private readonly density: number;
  private readonly wordsBox: Box;
  private readonly coat: OpeningCoat;
  private lettering: KnifePass | null = null;
  private places: { headline: Box; sitePage: Box } | null = null;
  private elapsed = 0;
  private failed = false;

  constructor(
    private readonly scene: OpeningScene,
    private readonly paint: OpeningPaint,
    /** How much faster than usual to play. */
    private readonly pace: number,
  ) {
    // First, so that if anything below fails the hero is known to have started and is put right.
    this.enter("painting");
    const { coat, words } = scene;
    this.density = coatDensity(this.screen, window.devicePixelRatio || 1);
    layOut(coat, this.screen);
    coat.width = Math.round(this.screen.width * this.density);
    coat.height = Math.round(this.screen.height * this.density);
    this.wordsBox = largeWordsBox(this.screen, paint.lettering.naturalWidth / paint.lettering.naturalHeight);
    layOut(words, this.wordsBox);
    sizeForLettering(words, this.wordsBox, paint.lettering);
    this.coat = new OpeningCoat(coat, paint.strokes);
  }

  get finished(): boolean {
    return this.failed || this.elapsed >= OPENING_MS;
  }

  /** A drawing error finishes the opening, so whoever is playing it shows the hero. */
  frame(): void {
    try {
      this.draw();
    } catch {
      this.failed = true;
    }
  }

  private draw() {
    this.elapsed = (performance.now() - this.started) * this.pace;
    if (this.finished) return;
    this.coat.lay(this.elapsed);
    this.letter();
    if (this.elapsed >= SETTLE_AT) this.settle();
  }

  private enter(phase: OpeningPhase) {
    this.scene.hero.dataset.opening = phase;
  }

  private letter() {
    if (this.elapsed < WORDS_AT || this.lettering?.finished) return;
    this.lettering ??= new KnifePass(this.scene.words, "lay", this.paint.lettering, -0.1, this.pace);
    this.lettering.frame();
  }

  private settle() {
    const { scene, screen } = this;
    // Measured only now, once the page's fonts have had time to arrive.
    this.places ??= { headline: boxOnPage(scene.headline), sitePage: boxOnPage(scene.sitePage) };
    const t = progressOf(this.elapsed, SETTLE_AT, SETTLE_MS);
    const eased = settleEase(t);
    this.enter(eased < CLEAR_OF_COPY ? "settling" : "landed");
    scene.words.style.transform = transformBetween(this.wordsBox, boxBetween(this.wordsBox, this.places.headline, eased));

    const window = boxBetween(screen, this.places.sitePage, eased);
    const placed = coverBox(screen, window);
    const visible = boxWithin(screen, placed, window);
    scene.coat.style.transform = transformBetween(screen, placed);
    const localScale = screen.width / placed.width;
    scene.coat.style.clipPath = coatOutline(visible, WINDOW_RADIUS * eased * localScale, TORN_BY * Math.sin(Math.PI * eased) * localScale);
    if (this.elapsed >= SCRAPE_AT) this.coat.scrape(this.elapsed - SCRAPE_AT, this.onCanvas(visible));
  }

  private onCanvas(box: Box): Box {
    return { left: box.left * this.density, top: box.top * this.density, width: box.width * this.density, height: box.height * this.density };
  }
}

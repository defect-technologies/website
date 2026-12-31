import { useEffect, type RefObject } from "react";
import { LARGE_WORDS, STROKE_SHEET } from "@/content/openingStrokes";
import { OPENING_END, openingPace } from "@/lib/openingGate";
import { play } from "@/paint/knifePass";
import { OPENING_MS, WelcomeOpening, type OpeningPaint, type OpeningScene } from "@/paint/welcomeOpening";

async function decoded(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** Waits for the headline's own painting too, so it is there to take over from the large one. */
async function openingPaint(headline: HTMLImageElement): Promise<OpeningPaint> {
  const [strokes, lettering] = await Promise.all([decoded(STROKE_SHEET.src), decoded(LARGE_WORDS), headline.decode()]);
  return { strokes, lettering };
}

function sceneAround(coat: HTMLCanvasElement | null, words: HTMLCanvasElement | null): OpeningScene | null {
  const hero = coat?.closest("section");
  const headline = hero?.querySelector<HTMLImageElement>("h1 img");
  const sitePage = hero?.querySelector<HTMLElement>("[data-site-page]");
  return coat && words && hero && headline && sitePage ? { hero, coat, words, headline, sitePage } : null;
}

/** Frees the canvas's memory and undoes its placing. The hero's `done` phase has already taken it out of the layout. */
function putAway(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
  canvas.removeAttribute("style");
}

/** Starts the opening if there is still time for it, and returns how to stop it where it is. */
function perform(scene: OpeningScene, paint: OpeningPaint, end: () => void): (() => void) | null {
  const pace = openingPace(Number(scene.hero.dataset.openingDeadline) - performance.now(), OPENING_MS);
  if (pace === null) {
    end();
    return null;
  }
  const playing = play(new WelcomeOpening(scene, paint, pace));
  void playing.done.then(end);
  return playing.cancel;
}

/** Plays the opening if the gate script held the hero back for it and the visitor is still waiting when the paint is ready. */
export function useWelcomeOpening(coat: RefObject<HTMLCanvasElement | null>, words: RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const scene = sceneAround(coat.current, words.current);
    if (scene?.hero.dataset.opening !== "waiting") return;
    const { hero } = scene;
    let over = false;
    let cancel: (() => void) | null = null;

    const end = () => {
      if (!over) hero.dispatchEvent(new Event(OPENING_END));
    };
    const stop = () => {
      over = true;
      cancel?.();
      cancel = null;
      putAway(scene.coat);
      putAway(scene.words);
    };
    hero.addEventListener(OPENING_END, stop, { once: true });
    openingPaint(scene.headline)
      .then((paint) => {
        if (!over) cancel = perform(scene, paint, end);
      })
      .catch(end);

    return () => {
      // React's rehearsal in development also lands here, with the hero still on the page and waiting for the real run.
      if (cancel || !hero.isConnected) end();
      over = true;
      hero.removeEventListener(OPENING_END, stop);
    };
  }, [coat, words]);
}

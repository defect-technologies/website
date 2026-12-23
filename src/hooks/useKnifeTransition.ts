import { useEffect, useRef, type RefObject } from "react";
import { fitToDisplay } from "@/paint/canvas";
import { DripFlow } from "@/paint/dripFlow";
import { KnifePass, play } from "@/paint/knifePass";

/** A painting baked in two parts, so its drips can run after the knife has laid it. */
export type DripLayers = { dry: string; drips: string };

type Options = { ready: boolean; animate: boolean; drips?: DripLayers };

type Run = { cancelled: boolean; stop: () => void };

function showImage(image: HTMLImageElement, visible: boolean) {
  image.style.opacity = visible ? "1" : "0";
}

const loading = new Map<string, Promise<HTMLImageElement>>();

function loaded(source: string): Promise<HTMLImageElement> {
  const existing = loading.get(source);
  if (existing) return existing;
  const image = new Image();
  image.src = source;
  const ready = image.decode().then(() => image);
  loading.set(source, ready);
  return ready;
}

async function playUnlessCancelled(run: Run, animation: KnifePass | DripFlow) {
  if (run.cancelled) return;
  const playing = play(animation);
  run.stop = playing.cancel;
  await playing.done;
}

async function lay(canvas: HTMLCanvasElement, painting: HTMLImageElement, drips: DripLayers | undefined, run: Run) {
  if (!drips) return playUnlessCancelled(run, new KnifePass(canvas, "lay", painting));
  const [dry, layer] = await Promise.all([loaded(drips.dry), loaded(drips.drips)]);
  await playUnlessCancelled(run, new KnifePass(canvas, "lay", dry));
  await playUnlessCancelled(run, new DripFlow(canvas, dry, layer));
}

async function scrape(canvas: HTMLCanvasElement, painting: HTMLImageElement, run: Run) {
  canvas.getContext("2d")?.drawImage(painting, 0, 0, canvas.width, canvas.height);
  await playUnlessCancelled(run, new KnifePass(canvas, "scrape", painting));
}

/** False when the painting could not be loaded, so nothing should cover the words. */
function decoded(painting: HTMLImageElement): Promise<boolean> {
  return painting.decode().then(
    () => true,
    () => false,
  );
}

/** True once a headline has given up waiting for its painting and printed its words. */
function inkAlreadyShowing(words: HTMLElement | null): boolean {
  return words !== null && getComputedStyle(words).color !== "rgba(0, 0, 0, 0)";
}

/**
 * Stops words that are only waiting to be seen from giving up on their painting and printing. Words already printed
 * are left alone. Returns how to let go, which starts the wait afresh.
 */
export function holdInk(words: HTMLElement) {
  if (inkAlreadyShowing(words)) return;
  words.setAttribute("data-held", "");
  return () => words.removeAttribute("data-held");
}

export function useHeldInk(words: RefObject<HTMLElement | null>, waiting: boolean) {
  useEffect(() => {
    if (waiting && words.current) return holdInk(words.current);
  }, [words, waiting]);
}

function clearCanvas(canvas: HTMLCanvasElement) {
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}

type Change = { painting: HTMLImageElement; canvas: HTMLCanvasElement; shown: boolean; animate: boolean; drips?: DripLayers };

/** Plays the knife over the hidden image. If it cannot, the caller's finished image stands in. */
async function coverWithKnife({ painting, canvas, shown, drips }: Change, run: Run) {
  fitToDisplay(canvas);
  showImage(painting, false);
  try {
    await (shown ? lay(canvas, painting, drips, run) : scrape(canvas, painting, run));
  } catch {
    return;
  }
}

/** Brings the painting to `shown`. Resolves true once it is there, false if it was interrupted or never loaded. */
export async function cover(change: Change, run: Run): Promise<boolean> {
  const { painting, canvas, shown, animate } = change;
  if (!(await decoded(painting)) || run.cancelled) return false;
  const words = painting.closest<HTMLElement>(".painted-text");
  // A reader never loses words they are already reading, so those are covered without the knife.
  const still = !animate || (shown && inkAlreadyShowing(words));
  words?.setAttribute("data-covered", "");
  if (!still) await coverWithKnife(change, run);
  if (run.cancelled) return false;
  clearCanvas(canvas);
  showImage(painting, shown);
  return true;
}

/**
 * Lays a painting in with a palette knife when `shown` turns true and scrapes
 * it off when it turns false. The knife works on a canvas over the image; the
 * image itself only becomes visible once the knife has finished.
 */
export function useKnifeTransition(
  shown: boolean,
  image: RefObject<HTMLImageElement | null>,
  surface: RefObject<HTMLCanvasElement | null>,
  { ready, animate, drips }: Options,
) {
  const displayed = useRef(false);

  useEffect(() => {
    const painting = image.current;
    const canvas = surface.current;
    if (!ready || !painting || !canvas || displayed.current === shown) return;
    const previous = displayed.current;
    displayed.current = shown;

    const run: Run = { cancelled: false, stop: () => {} };
    let finished = false;
    void cover({ painting, canvas, shown, animate, drips }, run).then((done) => {
      finished = done;
    });

    // An interrupted knife puts things back as they were, so the next run
    // (a scroll the other way, or React re-running the effect) starts clean.
    return () => {
      run.cancelled = true;
      run.stop();
      if (finished) return;
      clearCanvas(canvas);
      displayed.current = previous;
      showImage(painting, previous);
    };
  }, [shown, ready, animate, drips, image, surface]);
}

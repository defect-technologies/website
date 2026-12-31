export const OPENING_SEEN_KEY = "welcome-opening-seen";
/** The most time from the hero being hidden to it being finished, however slowly the page loads. */
export const OPENING_LIMIT_MS = 2500;
/** The opening plays faster to make up for a late start, but any faster than this and it is only a flicker. */
export const SHORTEST_OPENING_MS = 1700;
/** How long the hero may wait, hidden, for its opening to start. */
export const OPENING_PATIENCE_MS = OPENING_LIMIT_MS - SHORTEST_OPENING_MS;
/**
 * Anything a visitor does that ends the opening at once. A click inside the preview reaches this page only as `blur`.
 * Phones also send `resize` while loading, as they fit the page to the screen, so it counts only once the opening has started.
 */
export const OPENING_ENDERS = ["pointerdown", "touchstart", "click", "wheel", "scroll", "keydown", "focusin", "blur", "resize"] as const;
/** Sent to the hero to end its opening, whoever ends it and however far it has got. */
export const OPENING_END = "openingend";

/**
 * `data-opening` on the hero: hidden until the paint is ready, hidden while paint covers it, then uncovered:
 * the browser window first, and the words under the headline once it has flown past them. An opening that has started
 * always ends at `done`; one that never started leaves nothing behind.
 */
export type OpeningPhase = "waiting" | "painting" | "settling" | "landed" | "done";

/**
 * Runs while the page is parsed, before the hero is drawn, so it never flashes. It hides the hero only when the
 * opening should play, and it alone ends the opening, so the hero comes back on time even if the page's own scripts
 * are slow, stop or fail. Without scripts nothing is ever hidden.
 */
export function openingGateScript(preloads: readonly string[]): string {
  return `(function(hero){try{
var arrival=performance.getEntriesByType("navigation")[0];
if(location.hash||scrollY>0||(arrival&&arrival.type!=="navigate")||matchMedia("(prefers-reduced-motion: reduce)").matches||sessionStorage.getItem("${OPENING_SEEN_KEY}"))return;
sessionStorage.setItem("${OPENING_SEEN_KEY}","1");
${JSON.stringify(preloads)}.forEach(function(src){new Image().src=src});
var enders=${JSON.stringify(OPENING_ENDERS)};
var end=function(){hero.dispatchEvent(new Event("${OPENING_END}"))};
var interrupt=function(event){if(event.type!=="resize"||hero.dataset.opening!=="waiting")end()};
var patience=setTimeout(function(){if(hero.dataset.opening==="waiting")end()},${OPENING_PATIENCE_MS});
var limit=setTimeout(end,${OPENING_LIMIT_MS});
hero.addEventListener("${OPENING_END}",function(){
clearTimeout(patience);clearTimeout(limit);
enders.forEach(function(type){removeEventListener(type,interrupt)});
if(hero.dataset.opening==="waiting")delete hero.dataset.opening;else hero.dataset.opening="done";
delete hero.dataset.openingDeadline;
},{once:true});
enders.forEach(function(type){addEventListener(type,interrupt,{passive:true})});
hero.dataset.openingDeadline=performance.now()+${OPENING_LIMIT_MS};
hero.dataset.opening="waiting";
}catch(error){}})(document.currentScript.parentElement)`;
}

/** How much faster than usual an opening `lasting` so long must play to fit in `remaining`, or null if it should not play. */
export function openingPace(remaining: number, lasting: number): number | null {
  return remaining >= SHORTEST_OPENING_MS ? Math.max(1, lasting / remaining) : null;
}

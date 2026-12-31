/** The strokes that open the welcome page, in the order the knife lays them. `place` counts down the screen from the top. */
export const OPENING_STROKES = [
  { place: 0, paint: "#f4c26b", trace: "#f28a2e", seed: 211, from: "left" },
  { place: 2, paint: "#e2421b", trace: "#f28a2e", seed: 97, from: "right" },
  { place: 1, paint: "#f28a2e", trace: "#f4c26b", seed: 587, from: "left" },
  { place: 3, paint: "#3d5a80", trace: "#98a6b8", seed: 341, from: "right" },
] as const;

/** One baked image with a row for each stroke, in the same order. `bladeWidth` is how much of a row's height is paint. */
export const STROKE_SHEET = { src: "/paint/opening-strokes.webp", width: 1600, rowHeight: 384, bladeWidth: 340 } as const;

/** The welcome headline, painted large enough to fill a screen. */
export const LARGE_WORDS = "/paint/opening-words.webp";

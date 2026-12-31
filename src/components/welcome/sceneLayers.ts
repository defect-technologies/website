import type { CSSProperties } from "react";
import type { IncludedKind } from "@/content/welcome";

/** Where a layer starts and how it travels to its place in the finished picture. */
type Move = { from: CSSProperties; transition: string };

export type SceneLayer = {
  name: string;
  move?: Move;
  /** A second movement at the same time, such as the arc of something thrown sideways. */
  sway?: Move;
  /** Its place in the finished picture, when that isn't the whole layer. */
  rest?: CSSProperties;
  /** Laid by the palette knife, the way the site's headlines are. */
  knife?: boolean;
};

export type Scene = { width: number; height: number; layers: SceneLayer[] };

const KNIFE_EASE = "cubic-bezier(0.2, 0, 0, 1)";
const WRITING = "1500ms cubic-bezier(0.45, 0, 0.55, 1) 150ms";
/** A lamp that catches, dips and stays on. */
const FLICKER = "linear(0, 0.85 9%, 0.15 17%, 0.2 26%, 0.95 36%, 0.6 44%, 1 62%, 1)";
/** Past 1 the photo is above where it lands, so it leaves the envelope upwards and drops onto the page. */
const THROWN = "linear(0, 1.4 9%, 3.2 19%, 4.4 29%, 4.8 39%, 4.6 51%, 3.8 65%, 2.6 79%, 1.5 91%, 1)";
const SCRIBBLE = "linear(0, 1.6 8%, -0.2 17%, 1.7 26%, -0.3 35%, 1.6 44%, -0.2 53%, 1.7 62%, -0.2 71%, 1.5 80%, 0.4 90%, 1)";

/** Each bar's share of the picture's width, as insets from the left and the right. */
const BAR_COLUMNS = [
  [19.7, 65.1],
  [34.9, 50],
  [50, 34.9],
  [65.1, 19],
];
const BAR_BASELINE = 70;

function growingBar([left, right]: number[], index: number): SceneLayer {
  return {
    name: "bars",
    rest: { clipPath: `inset(0% ${right}% 0% ${left}%)` },
    move: { from: { clipPath: `inset(${BAR_BASELINE}% ${right}% 0% ${left}%)` }, transition: `clip-path 900ms ${KNIFE_EASE} ${150 + index * 130}ms` },
  };
}

/** The painted scenes baked by scripts/paintWelcomeScenes.mts, bottom layer first, and the one thing that happens in each. */
export const SCENES: Record<IncludedKind, Scene> = {
  website: { width: 1280, height: 960, layers: [{ name: "ground" }, { name: "site", knife: true }] },
  hosting: {
    width: 912,
    height: 720,
    layers: [{ name: "ground" }, { name: "light", move: { from: { opacity: 0 }, transition: `opacity 1100ms ${FLICKER} 250ms` } }, { name: "awning" }],
  },
  updates: {
    width: 1280,
    height: 720,
    layers: [
      { name: "ground" },
      {
        name: "photo",
        rest: { transformOrigin: "73.1% 48%" },
        move: { from: { translate: "-47.3% 0" }, transition: "translate 950ms cubic-bezier(0.5, 0, 0.3, 1) 600ms" },
        sway: {
          from: { translate: "0 7.5%", rotate: "-7deg", scale: "0.8" },
          transition: `translate 1400ms ${THROWN} 200ms, rotate 900ms ease-in-out 700ms, scale 900ms ease-in-out 700ms`,
        },
      },
      { name: "pocket" },
    ],
  },
  editor: {
    width: 1280,
    height: 720,
    layers: [
      { name: "ground" },
      { name: "words", rest: { clipPath: "inset(0% 38.6% 0% 0%)" }, move: { from: { clipPath: "inset(0% 85.6% 0% 0%)" }, transition: `clip-path ${WRITING}` } },
      {
        name: "pencil",
        move: { from: { translate: "-47% 0" }, transition: `translate ${WRITING}` },
        sway: { from: { translate: "0 -2.5%" }, transition: `translate 1500ms ${SCRIBBLE} 150ms` },
      },
    ],
  },
  report: { width: 912, height: 720, layers: [{ name: "ground" }, ...BAR_COLUMNS.map(growingBar)] },
};

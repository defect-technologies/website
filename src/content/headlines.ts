export type Typeface = "display" | "script";
export type Speaker = "studio" | "you";

/** Shared by the site and by the script that bakes the paintings, so both set the text identically. */
/** `descenderOverflow` is how far, in ems, a g, j, p, q or y reaches below the line box at that line height. */
export const TYPEFACES: Record<Typeface, { family: string; weight: number; lineHeight: number; descenderOverflow: number }> = {
  display: { family: "Big Shoulders", weight: 900, lineHeight: 0.92, descenderOverflow: 0.15 },
  script: { family: "Dr Sugiyama", weight: 400, lineHeight: 1.25, descenderOverflow: 0.11 },
};

export type Headline = {
  id: string;
  lines: string[];
  typeface: Typeface;
  ink: string;
  seed: number;
  /** Colours for a band of knife strokes around the words. Only the wordmark has one; everything else is just its letters. */
  band?: string[];
};

/** How far a painting overhangs its text, in ems: a band reaches well past it, bare letters only by their ragged edges. */
export function paintReach(headline: Headline) {
  const reach = headline.band ? { x: 0.45, y: 0.5 } : { x: 0.08, y: 0.1 };
  return { x: reach.x, top: reach.y, bottom: reach.y + TYPEFACES[headline.typeface].descenderOverflow };
}

const INK = "#17161a";
const VERMILION = "#e2421b";

const EMBER = ["#e2421b", "#f28a2e", "#f4c26b", "#8a8580", "#2d2a32"];

/** What a visitor's own knife strokes are loaded with. */
export const BRUSH_PAINTS = ["#e2421b", "#f28a2e", "#f4c26b", "#3d5a80", "#98a6b8"];

export const WORDMARK: Headline = {
  id: "wordmark",
  lines: ["defect.tech"],
  typeface: "script",
  ink: INK,
  seed: 5,
  band: EMBER,
};

export type ConversationLine = Headline & { speaker: Speaker; scale: number };

function studioSays(id: string, text: string, scale: number, seed: number): ConversationLine {
  return { id, lines: [text], typeface: "display", ink: INK, seed, speaker: "studio", scale };
}

function youSay(id: string, text: string, scale: number, seed: number): ConversationLine {
  return { id, lines: [text], typeface: "display", ink: VERMILION, seed, speaker: "you", scale };
}

export const CONVERSATION: ConversationLine[] = [
  studioSays("what-do-you-want", "what do you want?", 1, 11),
  youSay("something-beautiful", "something beautiful?", 0.96, 23),
  studioSays("oh", "oh.", 1.25, 37),
  youSay("oh-question", "oh?", 1.25, 41),
  studioSays("we-can-do-that", "we can do that.", 1, 53),
];

export const WEBSITES: Headline = {
  id: "we-make-websites",
  lines: ["we make", "websites."],
  typeface: "display",
  ink: INK,
  seed: 61,
};

export const SAVINGS: Headline = {
  id: "we-save-money",
  lines: ["we save small", "businesses money."],
  typeface: "display",
  ink: INK,
  seed: 67,
};

export const CLOSING: Headline = {
  id: "good-technology",
  lines: ["we make good technology", "for good people"],
  typeface: "display",
  ink: INK,
  seed: 71,
};

export const TEAM_TITLE: Headline = {
  id: "two-of-us",
  lines: ["the two of us"],
  typeface: "display",
  ink: INK,
  seed: 79,
};

export const TEAM_NAMES: Record<"boris" | "brendan", Headline> = {
  boris: { id: "name-boris", lines: ["Boris Nezlobin"], typeface: "display", ink: INK, seed: 83 },
  brendan: { id: "name-brendan", lines: ["Brendan Giang"], typeface: "display", ink: INK, seed: 89 },
};

export const WELCOME: Headline = {
  id: "make-it-live",
  lines: ["let's make", "it live."],
  typeface: "display",
  ink: INK,
  seed: 97,
};

export const SIGNED_UP: Headline = {
  id: "youre-in",
  lines: ["you're in."],
  typeface: "display",
  ink: VERMILION,
  seed: 101,
};

export const NOT_FOUND: Headline = {
  id: "page-not-found",
  lines: ["we can't find", "that page."],
  typeface: "display",
  ink: INK,
  seed: 103,
};

export const REBUILDING: Headline = {
  id: "being-rebuilt",
  lines: ["we're rebuilding", "your preview."],
  typeface: "display",
  ink: INK,
  seed: 103,
};

export const TAKEN_DOWN: Headline = {
  id: "taken-down",
  lines: ["we took down", "your preview."],
  typeface: "display",
  ink: INK,
  seed: 107,
};

export const ALL_HEADLINES: Headline[] = [
  WORDMARK,
  ...CONVERSATION,
  WEBSITES,
  SAVINGS,
  CLOSING,
  TEAM_TITLE,
  ...Object.values(TEAM_NAMES),
  WELCOME,
  SIGNED_UP,
  NOT_FOUND,
  REBUILDING,
  TAKEN_DOWN,
];

export const SPEAKER_LABEL: Record<Speaker, string> = {
  studio: "defect.tech",
  you: "You",
};

// What a note written while deciding on three designs asks for, item by item. Designers write as they think ("I like
// the icon of B", "something seems wrong with C", "ban the display font in C") and press a button. Each item is routed
// to where it can act: the build of the chosen design, a part taken from another design, the lessons the next designs
// learn from, or a font no design may use again.

import type { BoardLetter, BoardOption } from "./boards";

/** The parts of a design that can be carried from one design into another. */
export const BOARD_PARTS = ["motif", "colours", "type", "buttons", "photos", "art"] as const;
export type BoardPart = (typeof BOARD_PARTS)[number];

export const ITEM_KINDS = ["build", "remark", "ban"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export type FontRole = "heading" | "body";

export interface ReadingItem {
  /** The writer's own words for this item, copied from the note. */
  words: string;
  /** build: the built site must do it. remark: about a design nobody builds, for the next designs to learn from. ban: a font never used again. */
  kind: ItemKind;
  /** For a build item, what the built site must do or show, in one plain sentence. */
  asks: string;
  /** A part of another design the chosen design takes. */
  takes: { letter: BoardLetter; part: BoardPart } | null;
  /** The font a ban item bans, and the role it is banned in (null: every role). */
  font: { family: string; role: FontRole | null } | null;
}

export interface NoteReading {
  items: ReadingItem[];
}

/** The decision a note was written with: the option chosen or revised, or the one selected while asking for three new designs. */
export interface NoteDecision {
  verdict: "chose" | "revise" | "redraw";
  letter: BoardLetter | null;
}

const PART_WORDS: Record<BoardPart, string> = {
  motif: "motif and icon",
  colours: "colours",
  type: "type",
  buttons: "buttons",
  photos: "photo treatment",
  art: "drawings",
};

export const partWords = (part: BoardPart) => PART_WORDS[part];

const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** The family a ban names, matched to a face one of the designs uses, with the role it plays there. */
function bannedFace(family: string, options: BoardOption[]): { family: string; role: FontRole } | null {
  for (const option of options) {
    for (const role of ["heading", "body"] as const) {
      if (plain(option.fonts[role]) === plain(family)) return { family: option.fonts[role], role };
    }
  }
  return null;
}

function checkedTakes(item: ReadingItem, options: BoardOption[], decision: NoteDecision): ReadingItem["takes"] {
  const takes = item.takes;
  if (!takes || decision.verdict === "redraw" || takes.letter === decision.letter) return null;
  return options.some((option) => option.letter === takes.letter) && BOARD_PARTS.includes(takes.part) ? takes : null;
}

/** One item held to what the note and the designs allow, or null when its words aren't the writer's. */
function checkedItem(item: ReadingItem, note: string, options: BoardOption[], decision: NoteDecision): ReadingItem | null {
  if (!plain(item.words) || !plain(note).includes(plain(item.words))) return null;
  if (item.kind === "ban") {
    const face = item.font ? bannedFace(item.font.family, options) : null;
    if (face) return { ...item, takes: null, font: { family: face.family, role: item.font?.role === null ? null : face.role } };
    return { ...item, kind: "remark", takes: null, font: null };
  }
  return { ...item, takes: checkedTakes(item, options, decision), font: null };
}

/**
 * The reader's items held to the note and the designs: words that aren't the writer's are dropped, a ban names a font one
 * of the designs uses, and a part is taken only from a design that isn't the chosen one. When nothing is left, the whole
 * note is one build item, so nothing the writer said is lost.
 */
export function checkedReading(items: ReadingItem[], note: string, options: BoardOption[], decision: NoteDecision): NoteReading {
  const kept = items.map((item) => checkedItem(item, note, options, decision)).filter((item): item is ReadingItem => item !== null);
  return { items: kept.length ? kept : [wholeNote(note)] };
}

export function wholeNote(note: string): ReadingItem {
  return { words: note.trim(), kind: "build", asks: "", takes: null, font: null };
}

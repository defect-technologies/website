import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardLetter, BoardOption } from "./boards";
import { checkedReading, type ReadingItem } from "./noteReading";

// Black Heron Labs' boards of Dec 7, 2026, as far as a note about them needs.
const FONTS: Record<BoardLetter, { heading: string; body: string }> = {
  a: { heading: "Syne", body: "Instrument Sans" },
  b: { heading: "Halibut", body: "Hanken Grotesk" },
  c: { heading: "Le Murmure", body: "Cabin" },
};

function option(letter: BoardLetter): BoardOption {
  return {
    letter,
    boldness: 2,
    name: { a: "Pencil on white", b: "Marsh fog", c: "Night lab" }[letter],
    idea: "",
    palette: { background: "#ffffff", accent: "#2f3b45" },
    fonts: FONTS[letter],
    layout: "split-hero",
    controls: { shape: "square", fill: "solid", case: "sentence", weight: "bold", link: "underline" },
    motif: { name: { a: "Heron head", b: "Heron on one leg", c: "Crest plume" }[letter], from: "Their logo." },
    headline: "Black Heron Labs",
    line: "",
    photoTreatment: "plain",
    texture: "none",
    explores: false,
    pictures: { board: `https://x/${letter}.jpg`, desktop: `https://x/${letter}-desktop.jpg`, phone: `https://x/${letter}-phone.jpg` },
  };
}

const OPTIONS = [option("a"), option("b"), option("c")];
const NOTE = "something seems wrong with option C. also ban the display font in option C. I like the icon of B, but above the fold option B just looks wrong. I would choose A.";
const item = (extra: Partial<ReadingItem>): ReadingItem => ({ words: "", kind: "build", asks: "", takes: null, font: null, ...extra });

test("a remark, a ban and a part of another design are each kept for what they are", () => {
  const reading = checkedReading(
    [
      item({ words: "something seems wrong with option C.", kind: "remark" }),
      item({ words: "also ban the display font in option C.", kind: "ban", font: { family: "le murmure", role: "heading" } }),
      item({ words: "I like the icon of B", asks: "Use B's heron on one leg as the motif and site icon.", takes: { letter: "b", part: "motif" } }),
    ],
    NOTE,
    OPTIONS,
    { verdict: "chose", letter: "a" },
  );
  assert.deepEqual(
    reading.items.map((entry) => [entry.kind, entry.takes, entry.font]),
    [
      ["remark", null, null],
      ["ban", null, { family: "Le Murmure", role: "heading" }],
      ["build", { letter: "b", part: "motif" }, null],
    ],
  );
});

test("words the writer never wrote are dropped, and with nothing left the whole note is built", () => {
  const reading = checkedReading([item({ words: "Make the logo bigger." })], NOTE, OPTIONS, { verdict: "chose", letter: "a" });
  assert.deepEqual(reading.items, [item({ words: NOTE })]);
});

test("a ban that names no font on the boards is only a remark", () => {
  const [kept] = checkedReading([item({ words: "ban the display font in option C", kind: "ban", font: { family: "Comic Sans", role: null } })], NOTE, OPTIONS, { verdict: "chose", letter: "a" }).items;
  assert.equal(kept.kind, "remark");
  assert.equal(kept.font, null);
});

test("nothing is taken from the chosen design itself, or into designs that won't be built", () => {
  const takesFromA = item({ words: "I would choose A.", takes: { letter: "a", part: "colours" } });
  assert.equal(checkedReading([takesFromA], NOTE, OPTIONS, { verdict: "chose", letter: "a" }).items[0].takes, null);
  const takesFromB = item({ words: "I like the icon of B", takes: { letter: "b", part: "motif" } });
  assert.equal(checkedReading([takesFromB], NOTE, OPTIONS, { verdict: "redraw", letter: null }).items[0].takes, null);
});

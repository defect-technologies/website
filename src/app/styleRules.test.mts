/** Shared styles have one definition each. These read the source, so a second copy fails here. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("..", import.meta.url));

const components = readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".tsx"))
  .map((path) => ({ path, text: readFileSync(join(SOURCE, path), "utf8") }));

const filesWith = (pattern: RegExp) => components.filter(({ text }) => pattern.test(text)).map(({ path }) => path);

const styles = readFileSync(join(SOURCE, "app/globals.css"), "utf8");

const color = (name: string) => styles.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))![1];

function luminance(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

const contrast = (one: string, other: string) => {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
};

test("faint text is readable on all three papers", () => {
  for (const paper of ["paper", "paper-shade", "surface"]) {
    const ratio = contrast(color("ink-faint"), color(paper));
    assert.ok(ratio >= 4.5, `${paper}: ${ratio.toFixed(2)}`);
  }
});

/** A legal document, the call page and the sign-up celebration set their own title sizes. */
const OWN_TITLE_SIZE = ["components/legal/LegalPage.tsx", "app/call/page.tsx", "components/welcome/SignedUpClient.tsx", "components/admin/review/ReviewStudio.tsx"];

test("a page title takes its size from the shared heading styles", () => {
  const sized = filesWith(/<h1[^>]*className=[^>]*\btext-\d?(xs|sm|base|lg|xl)\b(?<!text-sm)/);
  assert.deepEqual(sized.filter((path) => !OWN_TITLE_SIZE.includes(path)), []);
});

test("the card surface is written in one place", () => {
  assert.deepEqual(filesWith(/bg-surface shadow-card [^"`]*rounded-2xl|rounded-2xl [^"`]*bg-surface shadow-card/), ["components/admin/ui.tsx"]);
});

test("form controls take the control corner", () => {
  assert.deepEqual(filesWith(/\brounded-(md|lg)\b[^"`]*\bborder\b|\bborder\b[^"`]*\brounded-(md|lg)\b/), []);
});

test("facts are not strung together with middle dots", () => {
  assert.deepEqual(filesWith(/ · /), []);
});

test("a key cap has no border", () => {
  assert.deepEqual(filesWith(/<kbd[^>]*\bborder/), []);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { WEBSITES, WORDMARK } from "@/content/headlines";
import { STILL_QUERY } from "@/hooks/useStillLayout";

const { default: PaintedHeadline } = await import("./PaintedHeadline");
const { default: PaintedStage } = await import("./PaintedStage");
const { default: PaintedPortrait } = await import("./PaintedPortrait");

const headline = (props: Parameters<typeof PaintedHeadline>[0]) => renderToString(createElement(PaintedHeadline, props));
const stage = () => renderToString(createElement(PaintedStage));

test("only a page's title painting is fetched ahead", () => {
  assert.match(headline({ headline: WEBSITES, as: "h2" }), /<img[^>]*loading="lazy"[^>]*fetchPriority="low"/);
  assert.match(headline({ headline: WORDMARK, as: "h1" }), /<img[^>]*loading="eager"[^>]*fetchPriority="high"/);
});

test("a line not reached yet is marked as held", () => {
  assert.match(headline({ headline: WEBSITES, shown: false }), /data-held=""/);
  assert.doesNotMatch(headline({ headline: WEBSITES, shown: true }), /data-held/);
});

test("the server renders the same stage every reader gets", () => {
  const html = stage();
  assert.equal(html.match(/<h1/g)?.length, 1);
  assert.match(html, /still:h-auto/);
});

test("the first screen says the price, that you see it first, and where to ask", () => {
  const html = stage();
  assert.match(html, /\$79/);
  assert.match(html, /before you pay/);
  assert.match(html, /href="\/start"/);
});

test("a portrait offers a smaller file and waits unless it is on screen at the start", () => {
  const html = renderToString(createElement(PaintedPortrait, { file: "/team/someone", alt: "Portrait" }));
  assert.match(html, /someone-600\.webp 600w/);
  assert.match(html, /loading="lazy"/);
});

test("the stage is laid out still without scripts, on a very low window and for less motion", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const variant = css.slice(css.indexOf("@custom-variant still"), css.indexOf("@theme"));
  assert.match(variant, /html:not\(\.js\) &/);
  for (const condition of STILL_QUERY.split(", ")) assert.ok(variant.includes(`@media ${condition}`), condition);
  assert.doesNotMatch(stage(), /motion-reduce:/);
});

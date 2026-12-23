import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/link", { defaultExport: "a" });

const FILES = [
  "error.tsx",
  "global-error.tsx",
  "admin/(panel)/error.tsx",
  "admin/(panel)/not-found.tsx",
  "designer/(area)/error.tsx",
  "designer/(area)/not-found.tsx",
  "portal/(account)/error.tsx",
];

test("every area that can throw or miss a record has its own screen", () => {
  for (const file of FILES) assert.ok(existsSync(new URL(file, import.meta.url)), file);
});

test("the error screen offers to try again and never prints the error", async () => {
  const { default: ErrorScreen } = await import("../components/ErrorScreen");
  const markup = renderToStaticMarkup(createElement(ErrorScreen, { error: new Error("secret detail"), retry: () => {}, home: { href: "/admin", label: "Go to Today" } }));
  assert.match(markup, /role="alert"/);
  assert.match(markup, /Try again/);
  assert.doesNotMatch(markup, /secret detail/);
});

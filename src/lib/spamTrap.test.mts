import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import * as trapModule from "../components/SpamTrap";
import { TRAP_FIELD } from "./spamTrap";

/** The component compiles to CommonJS here, which wraps its default export once more. */
const loaded = trapModule.default as ComponentType & { default?: ComponentType };
const SpamTrap = loaded.default ?? loaded;

test("the hidden field has a name autofill leaves alone", () => {
  const markup = renderToString(createElement(SpamTrap));
  assert.ok(markup.includes(`name="${TRAP_FIELD}"`));
  assert.doesNotMatch(markup, /company|organization|address/i);
});

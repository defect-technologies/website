import assert from "node:assert/strict";
import { test } from "node:test";
import { businessDaysSince } from "./businessDays";

const FRIDAY_NOON = new Date("2026-11-27T20:00:00Z");
const at = (days: number) => new Date(FRIDAY_NOON.getTime() + days * 24 * 60 * 60 * 1000);

test("a weekend doesn't count as business days", () => {
  assert.equal(businessDaysSince(FRIDAY_NOON, at(2)), 0);
  assert.equal(businessDaysSince(FRIDAY_NOON, at(3)), 1);
  assert.equal(businessDaysSince(FRIDAY_NOON, at(4)), 2);
  assert.equal(businessDaysSince(FRIDAY_NOON, at(5)), 3);
});

test("part of a day isn't a day", () => {
  assert.equal(businessDaysSince(FRIDAY_NOON, new Date(at(3).getTime() - 60_000)), 0);
});

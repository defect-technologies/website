import assert from "node:assert/strict";
import { test } from "node:test";
import { hasRunningPlan, planEndsAt, planHasEnded, siteOnlineUntil } from "./cancellation";
import { previewWithoutBanner } from "./previewAddress";

const SECONDS = 1_900_000_000;
const at = (seconds: number) => new Date(seconds * 1000);
const running = { status: "active", cancel_at_period_end: false, cancel_at: null, canceled_at: null };
const ending = { ...running, cancel_at_period_end: true };

test("the end date comes from whichever field Stripe filled", () => {
  assert.equal(planEndsAt(running), null);
  assert.deepEqual(planEndsAt({ ...running, status: "canceled", ended_at: SECONDS, cancel_at: SECONDS + 9 }), at(SECONDS));
  assert.deepEqual(planEndsAt({ ...ending, cancel_at: SECONDS, current_period_end: SECONDS + 9 }), at(SECONDS));
  assert.deepEqual(planEndsAt({ ...ending, items: { data: [{ current_period_end: SECONDS }] } }), at(SECONDS));
  assert.deepEqual(planEndsAt({ ...ending, current_period_end: SECONDS }), at(SECONDS));
});

test("a site stays online for 30 days after cancelling, or to the end of the paid period if later", () => {
  const cancelledAt = new Date("2031-03-01T00:00:00Z");
  assert.deepEqual(siteOnlineUntil({ cancelledAt, planEndsAt: new Date("2031-03-05T00:00:00Z") }), new Date("2031-03-31T00:00:00Z"));
  assert.deepEqual(siteOnlineUntil({ cancelledAt, planEndsAt: new Date("2031-09-01T00:00:00Z") }), new Date("2031-09-01T00:00:00Z"));
  assert.equal(siteOnlineUntil({ cancelledAt: null, planEndsAt: null }), null);
});

test("a paid client keeps a running plan until the end date passes", () => {
  const now = new Date("2031-03-10T00:00:00Z");
  const paidAt = new Date("2030-01-01T00:00:00Z");
  assert.equal(planHasEnded({ planEndsAt: null }, now), false);
  assert.equal(hasRunningPlan({ paidAt, planEndsAt: new Date("2031-04-01T00:00:00Z") }, now), true);
  assert.equal(hasRunningPlan({ paidAt, planEndsAt: new Date("2031-03-01T00:00:00Z") }, now), false);
  assert.equal(hasRunningPlan({ paidAt: null, planEndsAt: null }, now), false);
});

test("a preview opened from the portal hides its banner and keeps its other parameters", () => {
  assert.equal(previewWithoutBanner("https://acme.example/menu?lang=es"), "https://acme.example/menu?lang=es&embed=1");
});

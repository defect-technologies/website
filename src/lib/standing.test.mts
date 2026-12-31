import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlagRow } from "@/server/bots/flags";
import type { PipelineRow } from "@/server/pipeline";
import { READY_TO_SEND } from "./flags";
import type { Cause, Step } from "./ladder";
import { payOf } from "./pay";
import { standingOf, standingWords } from "./standing";

const sendQuestion = { flag: { bot: "runner", options: [READY_TO_SEND, "Rebuild with a note"], headline: "Check the preview before it's sent" } } as FlagRow;
const otherQuestion = { flag: { bot: "onboarding", options: ["Yes", "No"], headline: "May we move their domain?" } } as FlagRow;

type Facts = { step: Step; beneath: Cause; flags: FlagRow[]; paid?: boolean };
const rowOf = ({ step, beneath, flags, paid = false }: Facts) =>
  ({ business: { firstSentAt: null, paidAt: paid ? new Date() : null }, place: { step, cause: flags.length > 0 ? "asks_you" : beneath }, beneath: { step, cause: beneath }, flags }) as unknown as PipelineRow;

test("a question about sending the preview holds a business that has not had it", () => {
  const standing = standingOf(rowOf({ step: "check", beneath: "check_held", flags: [sendQuestion] }));
  assert.equal(standing.cause, "asks_you");
  assert.equal(standingWords(standing), "Check the preview before it's sent");
});

test("the same question no longer hides that a client paid", () => {
  const standing = standingOf(rowOf({ step: "setting_up", beneath: "setup_working", flags: [sendQuestion], paid: true }));
  assert.equal(standing.cause, "setup_working");
  assert.deepEqual(standing.moot, [sendQuestion]);
});

test("a question that still matters comes before one that doesn't", () => {
  const standing = standingOf(rowOf({ step: "setting_up", beneath: "setup_working", flags: [sendQuestion, otherQuestion], paid: true }));
  assert.deepEqual(standing.asked, [otherQuestion]);
  assert.deepEqual(standing.moot, [sendQuestion]);
});

test("a bot's work falls to the founder while the bot is off, and the owner's turn stays theirs", () => {
  assert.equal(standingOf(rowOf({ step: "setting_up", beneath: "setup_working", flags: [], paid: true }), true).holder, "you");
  assert.equal(standingOf(rowOf({ step: "setting_up", beneath: "setup_working", flags: [], paid: true })).holder, "machine");
  assert.equal(standingOf(rowOf({ step: "talking", beneath: "talking_theirs", flags: [] }), true).holder, "them");
});

test("a business we can't email waits for a founder", () => {
  assert.equal(standingOf(rowOf({ step: "found", beneath: "found_no_email", flags: [] })).holder, "you");
});

const payer = { paidAt: null, cancelledAt: null, planEndsAt: null, plan: "", priceArm: 59 };

test("a business pays from the day it paid until its plan ends", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const paidAt = new Date("2026-12-24T12:00:00Z");
  assert.deepEqual([payOf(payer, now).pays, payOf(payer, now).amount], [false, "$0"]);
  const paying = payOf({ ...payer, paidAt, plan: "$79/month" }, now);
  assert.deepEqual([paying.pays, paying.amount, paying.per], [true, "$79", "a month"]);
  assert.equal(payOf({ ...payer, paidAt, cancelledAt: paidAt, planEndsAt: new Date("2026-12-28T12:00:00Z") }, now).pays, false);
});

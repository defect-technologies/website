import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Bot } from "./bots";
import { botWatchChanges, needsFounder, recoveredEmail, stoppedEmail, type Conversation } from "./botWatch";

const now = new Date("2026-11-27T20:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe("botWatchChanges", () => {
  it("reports a bot past its limit once, and not one inside it", () => {
    const checkIns = new Map<Bot, Date>([
      ["outreach", minutesAgo(80)],
      ["client_care", minutesAgo(20)],
      ["overseer", minutesAgo(80)],
    ]);
    assert.deepEqual(botWatchChanges(checkIns, new Set(), now), { stopped: ["outreach"], recovered: [] });
    assert.deepEqual(botWatchChanges(checkIns, new Set<Bot>(["outreach"]), now), { stopped: [], recovered: [] });
  });

  it("reports a reported bot that checks in again", () => {
    const checkIns = new Map<Bot, Date>([["onboarding", minutesAgo(5)]]);
    assert.deepEqual(botWatchChanges(checkIns, new Set<Bot>(["onboarding"]), now), { stopped: [], recovered: ["onboarding"] });
  });

  it("leaves a bot with no key alone", () => {
    assert.deepEqual(botWatchChanges(new Map(), new Set(), now), { stopped: [], recovered: [] });
  });
});

describe("bot watch emails", () => {
  it("names each bot and when it last checked in", () => {
    const email = stoppedEmail(["outreach", "onboarding"], new Map<Bot, Date>([["outreach", minutesAgo(80)], ["onboarding", minutesAgo(90)]]), "https://defect.tech/admin/settings?s=connections");
    assert.equal(email.subject, "Outreach and Onboarding stopped checking in");
    assert.match(email.body, /- Outreach: last checked in Nov 27, 2026, 10:40 AM Pacific/);
    assert.equal(recoveredEmail(["runner"], "x").subject, "Preview runner checking in again");
  });
});

describe("needsFounder", () => {
  const healthy = new Map<Bot, Date | null>([["outreach", minutesAgo(5)]]);
  const hoursAgo = (hours: number) => minutesAgo(hours * 60);
  const wrote = (fields: Partial<Conversation> = {}): Conversation => ({ lastDirection: "in", lastAt: hoursAgo(1), stage: "replied", founderAnswers: false, ...fields });

  it("leaves a fresh reply to a working bot, and takes it after 16 hours", () => {
    assert.equal(needsFounder(wrote(), healthy, now), false);
    assert.equal(needsFounder(wrote({ lastAt: hoursAgo(17) }), healthy, now), true);
  });

  it("takes it at once when the bot has no key, never checked in or is late, or a founder answers them", () => {
    assert.equal(needsFounder(wrote(), new Map(), now), true);
    assert.equal(needsFounder(wrote(), new Map([["outreach", null]]), now), true);
    assert.equal(needsFounder(wrote(), new Map([["outreach", hoursAgo(3)]]), now), true);
    assert.equal(needsFounder(wrote({ founderAnswers: true }), healthy, now), true);
  });

  it("lets go of mail we answered, old mail and stages nobody is talking at", () => {
    assert.equal(needsFounder(wrote({ lastDirection: "out" }), new Map(), now), false);
    assert.equal(needsFounder(wrote({ lastAt: hoursAgo(15 * 24) }), new Map(), now), false);
    assert.equal(needsFounder(wrote({ stage: "lost" }), new Map(), now), false);
  });
});

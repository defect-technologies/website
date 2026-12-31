/**
 * Bot flags and what founders answer on them: a report only joins the same bot's card, a bot only flags its own leads,
 * and an answer reaches the bot that owns the lead now.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, it, mock } from "node:test";
import { eq } from "drizzle-orm";
import { BOT_STAGES, type Bot } from "@/lib/bots";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { READY_TO_SEND } from "@/lib/flags";
import type { NewFlag } from "./flags";

mock.module("server-only", {});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("../auth/session", { namedExports: { requireFounder: async () => ({ email: "founder@defect.tech" }) } });
const alerts: string[] = [];
mock.module("../flags/notify", {
  namedExports: {
    alertFounders: async (flag: { id: string }) => void alerts.push(flag.id),
    emailFounders: async () => {},
  },
});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const closeDatabase = await startEmptyTestDatabase();
const { db } = await import("../db/client");
const schema = await import("../db/schema");
const { closeFlagForBot, createFlag, flagForBot, listFlags, openFlags, raiseFlag } = await import("./flags");
const { inboundForBot, sortInbound } = await import("./inbound");
const { resolveFlagAction } = await import("@/app/admin/(panel)/review/actions");
const { closeRequest } = await import("../inbound/requests");
const { inbox } = await import("../inbox");
const { inboxWaiting } = await import("../today");

const database = await db();
const key = (bot: Bot) => ({ id: "key", bot, stages: BOT_STAGES[bot] }) as unknown as import("../db/schema").BotKey;

const flagBody = (over: Partial<NewFlag> = {}): NewFlag => ({
  headline: "The owner is waiting on us",
  needs: "decision",
  ask: "What should we say?",
  options: ["Yes", "No"],
  fixer: "either",
  topic: "other",
  urgent: false,
  details: "",
  ...over,
});

let leads = 0;
async function insertLead(stage: "new" | "sent" | "paid" | "live") {
  leads += 1;
  const [lead] = await database
    .insert(schema.businesses)
    .values({ slug: `lead-${leads}`, linkCode: `code-${leads}`, businessName: `Lead ${leads}`, email: `owner${leads}@example.com`, stage, foundDate: "2026-01-01" })
    .returning();
  return lead.id;
}

const stored = async (id: string) => (await database.select().from(schema.flags).where(eq(schema.flags.id, id)))[0];

async function answer(id: string, text: string) {
  const form = new FormData();
  form.set("id", id);
  form.set("intent", "answer");
  form.set("answer", text);
  await resolveFlagAction(form);
}

async function raiseEmailCard(email: string) {
  const [request] = await database.insert(schema.inboundRequests).values({ source: "email", email, subject: "Hello" }).returning();
  const { flagId } = await sortInbound(key("client_care"), request.id, { kind: "founder", reason: "Asks for a refund", name: "", businessName: "", website: "", about: "", flag: flagBody() });
  return { requestId: request.id, flagId: flagId! };
}

const listedIds = async (bot: Bot) => (await listFlags(key(bot), "answered")).flags.map((flag) => flag.id);

after(closeDatabase);
beforeEach(() => void (alerts.length = 0));

describe("raising flags", () => {
  it("leaves another bot's card on the same lead and topic as it was", async () => {
    const lead = await insertLead("sent");
    const { flag: runnerCard } = await raiseFlag("runner", lead, flagBody({ topic: "preview-review", headline: "Check the preview", link: "https://a.example" }));
    const { flag, merged } = await raiseFlag("outreach", lead, flagBody({ topic: "preview-review", headline: "Check the preview", link: "https://b.example" }));
    assert.equal(merged, false);
    assert.notEqual(flag.id, runnerCard.id);
    assert.equal((await stored(runnerCard.id)).link, "https://a.example");
  });

  it("tells a bot that moved the lead on how to send its flag anyway", async () => {
    const lead = await insertLead("paid");
    await assert.rejects(createFlag(key("outreach"), flagBody({ leadId: lead })), { status: 403, message: /again without leadId/ });
  });

  it("refuses the runner's topic and another bot's lead", async () => {
    const lead = await insertLead("sent");
    await assert.rejects(createFlag(key("outreach"), flagBody({ topic: "preview-review", leadId: lead })), { status: 403 });
    await assert.rejects(createFlag(key("client_care"), flagBody({ leadId: lead })), { status: 403 });
  });

  it("keeps one card and sends one alert for repeated urgent reports", async () => {
    const lead = await insertLead("sent");
    const report = () => raiseFlag("outreach", lead, flagBody({ urgent: true }));
    const first = await report();
    const second = await report();
    const third = await report();
    assert.deepEqual([first.alerted, second.alerted, third.alerted], [true, false, false]);
    assert.equal(third.flag.id, first.flag.id);
    assert.equal(alerts.length, 1);
  });

  it("joins a card about no lead only when headline and link match", async () => {
    const about = (link: string) => raiseFlag("overseer", null, flagBody({ link }));
    const first = await about("https://a.example");
    assert.equal((await about("https://a.example")).flag.id, first.flag.id);
    assert.notEqual((await about("https://b.example")).flag.id, first.flag.id);
  });
});

describe("a question whether a preview may be sent", () => {
  const isOpen = async (id: string) => (await openFlags()).some((row) => row.flag.id === id);
  const moveOn = (lead: string, reached: { firstSentAt: Date } | { paidAt: Date }) => database.update(schema.businesses).set(reached).where(eq(schema.businesses.id, lead));

  it("stops waiting for a founder once the owner was emailed or paid", async () => {
    for (const reached of [{ firstSentAt: new Date() }, { paidAt: new Date() }]) {
      const lead = await insertLead("new");
      const { flag } = await raiseFlag("runner", lead, flagBody({ topic: "preview-review", options: [READY_TO_SEND, "Rebuild with a note"] }));
      assert.equal(await isOpen(flag.id), true);
      await moveOn(lead, reached);
      assert.equal(await isOpen(flag.id), false);
    }
  });

  it("leaves a client's other questions and cards about no lead waiting", async () => {
    const lead = await insertLead("paid");
    await moveOn(lead, { paidAt: new Date() });
    const { flag: newPreview } = await raiseFlag("runner", lead, flagBody({ topic: "preview-review", headline: "Check Lead's new preview before the owner sees it" }));
    const { flag: noLead } = await raiseFlag("overseer", null, flagBody({ headline: "A card about no lead" }));
    assert.equal(await isOpen(newPreview.id), true);
    assert.equal(await isOpen(noLead.id), true);
  });
});

describe("answers", () => {
  it("go to the bot that owns the lead now, which closes them once acted on", async () => {
    const lead = await insertLead("sent");
    const { flag } = await raiseFlag("outreach", lead, flagBody());
    await database.update(schema.businesses).set({ stage: "paid" }).where(eq(schema.businesses.id, lead));
    await answer(flag.id, "Yes");

    assert.ok((await listedIds("onboarding")).includes(flag.id));
    assert.ok(!(await listedIds("outreach")).includes(flag.id));
    assert.equal((await flagForBot(key("onboarding"), flag.id)).flag.id, flag.id);
    await assert.rejects(closeFlagForBot(key("outreach"), flag.id, { reason: "Not mine" }), { status: 403 });

    const resolvedAt = (await stored(flag.id)).resolvedAt;
    await closeFlagForBot(key("onboarding"), flag.id, { reason: "Told the owner." });
    const closed = await stored(flag.id);
    assert.equal(closed.status, "closed");
    assert.equal(closed.note, "Yes\n\nDone: Told the owner.");
    assert.deepEqual(closed.resolvedAt, resolvedAt);
  });

  it("leave the list after 14 days", async () => {
    const lead = await insertLead("sent");
    const { flag } = await raiseFlag("outreach", lead, flagBody());
    await answer(flag.id, "Yes");
    await database.update(schema.flags).set({ resolvedAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000) }).where(eq(schema.flags.id, flag.id));
    assert.ok(!(await listedIds("outreach")).includes(flag.id));
  });

  it("can be read and closed again by the new owner after it is closed", async () => {
    const lead = await insertLead("sent");
    const { flag } = await raiseFlag("outreach", lead, flagBody());
    await database.update(schema.businesses).set({ stage: "paid" }).where(eq(schema.businesses.id, lead));
    await answer(flag.id, "Yes");
    await closeFlagForBot(key("onboarding"), flag.id, { reason: "Told the owner." });

    assert.equal((await flagForBot(key("onboarding"), flag.id)).flag.status, "closed");
    await assert.rejects(closeFlagForBot(key("onboarding"), flag.id, { reason: "Told the owner." }), { status: 409 });
  });

  it("to an email from an unknown sender hand it back to Client care to reply", async () => {
    const { requestId, flagId } = await raiseEmailCard("stranger@example.com");
    assert.equal((await inboundForBot(key("client_care"), requestId)).founderAnswer, "");

    await answer(flagId, "Refund them");

    const view = await inboundForBot(key("client_care"), requestId);
    assert.deepEqual([view.kind, view.status, view.founderAnswer], ["bot", "open", "Refund them"]);
    assert.ok((await listedIds("client_care")).includes(flagId));
  });

  it("keep that email waiting for a founder until someone replies or closes it", async () => {
    const { requestId, flagId } = await raiseEmailCard("waiting@example.com");
    const badge = await inboxWaiting();

    await answer(flagId, "I'll reply myself");

    const { waiting, all } = await inbox();
    assert.ok(waiting.some((item) => item.id === requestId));
    assert.equal(all.filter((item) => item.id === requestId).length, 1);
    assert.equal(await inboxWaiting(), badge);

    await closeRequest(requestId, "", "founder@defect.tech");

    assert.ok(!(await inbox()).all.some((item) => item.id === requestId));
    assert.equal(await inboxWaiting(), badge - 1);
    assert.equal((await stored(flagId)).note, "I'll reply myself\n\nDealt with in the admin.");
  });
});

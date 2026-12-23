/**
 * Which inbox answers, and whether the reply can join the Gmail thread.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

mock.module("server-only", {});
const { replyPlan } = await import("./route");

const cold = { id: "cold", email: "boris@send.example", isSender: true };
const hello = { id: "hello", email: "hello@defect.tech", isSender: false };
const mailboxes = [cold, hello];
const prospect = { stage: "replied" as const, paidAt: null, source: "search", email: "owner@shop.example", mailboxId: "cold", threadId: "first-thread" };
const inbound = (mailboxId: string, toAddress: string) => ({
  direction: "in" as const,
  kind: "inbound" as const,
  fromAddress: "owner@shop.example",
  toAddress,
  mailboxId,
  threadId: `thread-in-${mailboxId}`,
  headerMessageId: "<m@shop.example>",
});

describe("replyPlan", () => {
  it("answers a client from hello@ even when their lead has a cold inbox, without the cold thread", () => {
    const plan = replyPlan({ ...prospect, stage: "live" }, [inbound("cold", cold.email)], mailboxes);
    assert.equal(plan.mailbox, hello);
    assert.equal(plan.asStudio, true);
    assert.equal(plan.threadId, null);
    assert.equal(plan.inReplyTo, "<m@shop.example>");
  });

  it("answers a prospect from the inbox their copy was addressed to", () => {
    const plan = replyPlan(prospect, [inbound("hello", cold.email)], mailboxes);
    assert.equal(plan.mailbox, cold);
    assert.equal(plan.threadId, null);
  });

  it("answers a prospect who wrote to hello@ from hello@, in that thread", () => {
    const plan = replyPlan(prospect, [inbound("hello", hello.email)], mailboxes);
    assert.equal(plan.mailbox, hello);
    assert.equal(plan.threadId, "thread-in-hello");
  });

  it("never picks another inbox when the lead's is gone", () => {
    assert.equal(replyPlan({ ...prospect, mailboxId: "gone" }, [], mailboxes).mailbox, null);
  });

  it("writes to a prospect we never emailed from the cold sender", () => {
    const plan = replyPlan({ ...prospect, stage: "new", mailboxId: null, threadId: null }, [], mailboxes);
    assert.equal(plan.mailbox, cold);
    assert.equal(plan.threadId, null);
    assert.equal(plan.to, "owner@shop.example");
  });

  it("answers the person, not the auto-reply that came after", () => {
    const bounce = { ...inbound("cold", cold.email), kind: "automatic" as const, fromAddress: "mailer-daemon@googlemail.com" };
    assert.equal(replyPlan(prospect, [inbound("cold", cold.email), bounce], mailboxes).to, "owner@shop.example");
  });
});

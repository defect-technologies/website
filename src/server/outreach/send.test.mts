/**
 * What a cold email does to its lead when something fails, and what the daily limit counts.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/, with the Gmail send stood in for.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";

process.env.TZ = "UTC";
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

mock.module("server-only", {});
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });

type Delivery = Awaited<ReturnType<typeof import("../mail/outbox").deliver>>;
let coldInboxes: { id: string; email: string; isSender: boolean }[] | null = null;
let deliverImpl: (compose: (from: null) => unknown) => Promise<Delivery>;
mock.module("../mail/outbox", {
  namedExports: {
    deliver: (compose: (from: null) => unknown) => deliverImpl(compose),
    deliverCold: (compose: (from: null) => unknown) => deliverImpl(compose),
    coldMailboxes: async () => coldInboxes,
    connectedMailboxes: async () => [{ id: "00000000-0000-4000-8000-000000000001", email: "hello@defect.tech" }],
    sendingMailbox: async () => null,
    NoSendingInbox: class extends Error {},
  },
});

/** What the mail server lookup answers: a server unless a test says otherwise. */
let mxLookup: (domain: string) => Promise<{ exchange: string; priority: number }[]> = async () => [{ exchange: "mx.shop.example", priority: 10 }];
mock.module("node:dns/promises", { namedExports: { resolveMx: (domain: string) => mxLookup(domain) } });

/** What the preview's address answers to the check before each email: up unless a test says otherwise. */
let previewStatus = 200;
/** What else happens while an email is prepared, just before it is claimed. */
let duringPreviewCheck = async () => {};
globalThis.fetch = (async () => {
  await duringPreviewCheck();
  return new Response(null, { status: previewStatus, headers: previewStatus === 410 ? { "x-vercel-error": "DEPLOYMENT_DELETED" } : {} });
}) as typeof fetch;

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

const { releaseUnsent, sendOutreach, skipLead, unskipLead } = await import("./send");
const { sentToday } = await import("./queue");
const { SendOutcomeUnknown } = await import("../mail/gmail");
const { askFounder } = await import("../mail/founderCards");
const { saveOutreachSettings } = await import("../settings");
const { DEFAULT_SETTINGS } = await import("@/lib/emailTemplate");

const { activity, businesses, messages } = schema;
const founder = { email: "boris@defect.tech" } as never;
let businessId: string;

const delivered = (gmailId: string, mailbox: unknown = null) =>
  ({
    gmailId,
    threadId: `thread-${gmailId}`,
    headerMessageId: `<${gmailId}@cold.example>`,
    mailbox,
    email: { from: { name: "Boris", email: "cold@example.com" }, to: "owner@shop.example", subject: "Hi", body: "Hello" },
  }) as unknown as Delivery;

const savedBusiness = async () => (await database.select().from(businesses).where(eq(businesses.id, businessId)))[0];

before(async () => {
  await migrate(database, { migrationsFolder: "drizzle" });
  await saveOutreachSettings({ ...DEFAULT_SETTINGS, mailingAddress: "1 Main St, Los Angeles, CA", senderName: "Boris", dailyLimit: 50 }, "test");
});
after(async () => {
  await pglite.close();
});

beforeEach(async () => {
  coldInboxes = null;
  mxLookup = async () => [{ exchange: "mx.shop.example", priority: 10 }];
  previewStatus = 200;
  duringPreviewCheck = async () => {};
  await database.delete(activity);
  await database.delete(schema.flags);
  await database.delete(messages);
  await database.delete(businesses);
  [{ id: businessId }] = await database
    .insert(businesses)
    .values({
      slug: "shop",
      linkCode: "abc123",
      businessName: "Sunrise Bakery",
      nameConfirmedBy: "runner",
      email: "owner@shop.example",
      previewUrl: "https://shop.preview.example",
      priceArm: 59,
      problemSummary: "the site is slow",
      stage: "preview_built",
    })
    .returning({ id: businesses.id });
});

describe("the business's name", () => {
  it("refuses to email a placeholder name, and an unconfirmed one before the first email", async () => {
    deliverImpl = async () => delivered("never");
    await database.update(businesses).set({ businessName: "Los Angeles, CA" }).where(eq(businesses.id, businessId));
    const placeholder = await sendOutreach("first", businessId, founder);
    assert.match(placeholder.ok ? "" : placeholder.error, /is a place/);
    await database.update(businesses).set({ businessName: "Sunrise Bakery", nameConfirmedBy: "" }).where(eq(businesses.id, businessId));
    const unconfirmed = await sendOutreach("first", businessId, founder);
    assert.match(unconfirmed.ok ? "" : unconfirmed.error, /real name/);
    assert.equal((await savedBusiness()).firstSentAt, null);
  });
});

describe("an email that lost its link or has a variable we can't fill", () => {
  const settings = { ...DEFAULT_SETTINGS, mailingAddress: "1 Main St, Los Angeles, CA", senderName: "Boris", dailyLimit: 50 };
  after(() => saveOutreachSettings(settings, "test"));

  const refusedWith = async (change: Partial<typeof settings>) => {
    let sent = 0;
    deliverImpl = async () => {
      sent += 1;
      return delivered("never");
    };
    await saveOutreachSettings({ ...settings, ...change }, "test");
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(sent, 0);
    assert.equal((await savedBusiness()).firstSentAt, null);
    return result.ok ? "" : result.error;
  };

  it("sends nothing when the template has no preview link", async () => {
    assert.match(await refusedWith({ firstEmail: settings.firstEmail.replace("{link}", "our site") }), /preview link/);
  });

  it("sends nothing when the subject has a misspelt variable", async () => {
    assert.match(await refusedWith({ subject: "A new website for {busines}" }), /unfilled variable: \{busines\}/);
  });
});

describe("the inbox a cold email goes from", () => {
  it("refuses a first email while only the studio inbox is marked as the sender, and sends nothing", async () => {
    coldInboxes = [{ id: "studio", email: "hello@defect.tech", isSender: true }];
    let sent = 0;
    deliverImpl = async () => {
      sent += 1;
      return delivered("never");
    };
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error, /never goes out from defect\.tech/);
    assert.equal(sent, 0);
    assert.equal((await savedBusiness()).firstSentAt, null);
  });

  it("refuses a follow-up whose first email went from the studio inbox", async () => {
    coldInboxes = [{ id: "studio", email: "hello@defect.tech", isSender: false }, { id: "cold", email: "brendan@getdefect.com", isSender: true }];
    await database.update(businesses).set({ stage: "sent", firstSentAt: new Date(Date.now() - 9 * 86_400_000), mailboxId: null }).where(eq(businesses.id, businessId));
    const studioThread = { ...(await savedBusiness()), mailboxId: "studio" };
    const { failingChecks } = await import("./compose");
    const problems = failingChecks(studioThread, { ...DEFAULT_SETTINGS, mailingAddress: "1 Main St", senderName: "Boris" }, { blocked: new Set(), emailed: new Map(), mailboxes: coldInboxes }, { kind: "follow_up" });
    assert.ok(problems.some((problem) => /first email went from hello@defect\.tech/.test(problem)));
  });
});

describe("a request accepted while an email to the old contact is on its way out", () => {
  it("sends nothing to the old contact and keeps the address that asked", async () => {
    const { acceptRequest } = await import("../inbound/requests");
    const asker = { name: "Pat Lee", email: "pat@shop.example", businessName: "Sunrise Bakery", website: "", about: "A bakery" };
    const [request] = await database.insert(schema.inboundRequests).values({ ...asker, source: "form", kind: "request" }).returning();
    duringPreviewCheck = async () => {
      duringPreviewCheck = async () => {};
      await acceptRequest(request.id, asker, "boris@defect.tech");
    };
    let sends = 0;
    deliverImpl = async () => {
      sends += 1;
      return delivered("never");
    };
    await database.update(businesses).set({ website: "https://shop.example" }).where(eq(businesses.id, businessId));
    const result = await sendOutreach("first", businessId, founder);
    const lead = await savedBusiness();
    assert.deepEqual([result.ok, sends, lead.email, lead.source, lead.firstSentAt], [false, 0, "pat@shop.example", "request", null]);
    await database.delete(schema.inboundRequests);
  });
});

describe("sendOutreach after a failure", () => {
  it("opens the claim again when Gmail refused the email", async () => {
    deliverImpl = async () => {
      throw new Error("Gmail /messages/send answered 400");
    };
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(result.ok, false);
    assert.equal((await savedBusiness()).firstSentAt, null);
  });

  it("keeps the claim when Gmail may have accepted the email", async () => {
    deliverImpl = async () => {
      throw new SendOutcomeUnknown("Gmail /messages/send did not answer. The email may have gone out.");
    };
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error, /may have gone out/);
    assert.notEqual((await savedBusiness()).firstSentAt, null);
  });

  it("keeps the claim and reports the email as sent when saving the record fails", async () => {
    deliverImpl = async () => delivered("sent-1", { id: "not-a-database-id" });
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(result.ok, true);
    assert.notEqual((await savedBusiness()).firstSentAt, null);
    const [note] = await database.select().from(activity).where(eq(activity.businessId, businessId));
    assert.match(note.action, /sent/);
  });

  it("finishes the record when the mail sync already stored the same Gmail message", async () => {
    await database.insert(messages).values({ businessId, direction: "out", kind: "reply", gmailId: "sent-2", fromAddress: "cold@example.com", toAddress: "owner@shop.example", body: "Hello" });
    deliverImpl = async () => delivered("sent-2");
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(result.ok, true);
    assert.equal((await savedBusiness()).stage, "sent");
  });
});

describe("the preview check before an email", () => {
  it("refuses a first email to a preview Vercel deleted, sends nothing, and starts the lead over", async () => {
    let sends = 0;
    deliverImpl = async () => {
      sends += 1;
      return delivered("never");
    };
    previewStatus = 410;
    const result = await sendOutreach("first", businessId, founder);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error, /^Nothing was sent: the preview at https:\/\/shop\.preview\.example is gone/);
    assert.equal(sends, 0);
    const lead = await savedBusiness();
    assert.equal(lead.firstSentAt, null);
    assert.equal(lead.stage, "new");
    assert.equal(lead.previewUrl, "");
  });

  it("refuses an email while the preview doesn't load, and leaves the lead as it is", async () => {
    previewStatus = 503;
    const result = await sendOutreach("first", businessId, founder);
    assert.match(result.ok ? "" : result.error, /didn't load \(it answered 503\)/);
    assert.equal((await savedBusiness()).stage, "preview_built");
  });
});

describe("the daily limit at the moment of sending", () => {
  it("lets only one of two founders send when one email is left under the limit", async () => {
    await saveOutreachSettings({ ...DEFAULT_SETTINGS, mailingAddress: "1 Main St, Los Angeles, CA", senderName: "Boris", dailyLimit: 1 }, "test");
    const [{ id: otherId }] = await database
      .insert(businesses)
      .values({ slug: "other", linkCode: "def456", businessName: "Marigold Florist", nameConfirmedBy: "runner", email: "owner@other.example", previewUrl: "https://other.preview.example", priceArm: 59, problemSummary: "the site is slow", stage: "preview_built" })
      .returning({ id: businesses.id });
    let sends = 0;
    deliverImpl = async () => {
      sends += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return delivered(`race-${sends}`);
    };
    try {
      const results = await Promise.all([sendOutreach("first", businessId, founder), sendOutreach("first", otherId, founder)]);
      assert.equal(results.filter((result) => result.ok).length, 1);
      assert.equal(sends, 1);
    } finally {
      await saveOutreachSettings({ ...DEFAULT_SETTINGS, mailingAddress: "1 Main St, Los Angeles, CA", senderName: "Boris", dailyLimit: 50 }, "test");
    }
  });
});

describe("unskipLead", () => {
  const skipThenUndo = async () => {
    await skipLead(await savedBusiness(), founder, "Skipped from the outreach queue.");
    assert.equal((await savedBusiness()).stage, "lost");
    await unskipLead(await savedBusiness(), founder);
    return savedBusiness();
  };

  it("puts a lead with no first email back in the first-email queue", async () => {
    assert.equal((await skipThenUndo()).stage, "preview_built");
  });

  it("puts a lead that was already emailed back where its follow-up is due", async () => {
    await database.update(businesses).set({ stage: "sent", firstSentAt: new Date() }).where(eq(businesses.id, businessId));
    assert.equal((await skipThenUndo()).stage, "sent");
  });

  it("puts a lead that clicked back as clicked", async () => {
    await database.update(businesses).set({ stage: "clicked", firstSentAt: new Date(), clickedAt: new Date() }).where(eq(businesses.id, businessId));
    assert.equal((await skipThenUndo()).stage, "clicked");
  });
});

/** The Los Angeles midnight that began the current Pacific day. */
function pacificMidnight(): Date {
  const hourInLosAngeles = (date: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23" }).format(date));
  const now = new Date();
  const candidates = [-1, 0, 1].map((dayShift) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayShift, 7)));
  const candidate = candidates.flatMap((day) => [day, new Date(day.getTime() + 3_600_000)]).filter((moment) => hourInLosAngeles(moment) === 0 && moment <= now);
  return candidate[candidate.length - 1];
}

describe("sentToday", () => {
  it("counts from midnight in Los Angeles, not midnight on the server", async () => {
    const midnight = pacificMidnight();
    const sentAt = (offsetMs: number) => new Date(midnight.getTime() + offsetMs);
    const row = (gmailId: string, at: Date) => ({ businessId, direction: "out" as const, kind: "first" as const, gmailId, fromAddress: "a@b.c", toAddress: "d@e.f", body: "x", at });
    await database.insert(messages).values([row("before", sentAt(-3_600_000)), row("after", sentAt(3_600_000))]);
    assert.equal(await sentToday(), 1);
  });
});

describe("a send Gmail never confirmed", () => {
  const unanswered = async () => {
    throw new SendOutcomeUnknown("Gmail did not answer.");
  };

  it("stays claimed, asks a founder, and can be released once it has settled", async () => {
    deliverImpl = unanswered;
    await sendOutreach("first", businessId, founder);
    assert.ok((await savedBusiness()).firstSentAt);
    const [card] = await database.select().from(schema.flags);
    assert.equal(card.headline, "Did the email to Sunrise Bakery go out?");
    await releaseUnsent(businessId, founder);
    assert.ok((await savedBusiness()).firstSentAt);
    await database.update(businesses).set({ firstSentAt: new Date(Date.now() - 10 * 60_000) });
    await releaseUnsent(businessId, founder);
    assert.equal((await savedBusiness()).firstSentAt, null);
  });
});

describe("releasing an unconfirmed send", () => {
  it("leaves another email problem's card open", async () => {
    deliverImpl = async () => {
      throw new SendOutcomeUnknown("Gmail did not answer.");
    };
    await sendOutreach("first", businessId, founder);
    await askFounder({ id: businessId, businessName: "Sunrise Bakery" }, { headline: "An email to Sunrise Bakery bounced", ask: "Fix it.", details: "x", topic: "email-quality", urgent: false });
    await database.update(businesses).set({ firstSentAt: new Date(Date.now() - 10 * 60_000) });
    await releaseUnsent(businessId, founder);
    const open = (await database.select().from(schema.flags)).filter((card) => card.status === "open");
    assert.deepEqual(open.map((card) => card.headline), ["An email to Sunrise Bakery bounced"]);
  });
});

describe("a follow-up", () => {
  it("is refused once they answered", async () => {
    let sends = 0;
    deliverImpl = async () => {
      sends += 1;
      return delivered("never");
    };
    await database.update(businesses).set({ stage: "replied", firstSentAt: new Date(), repliedAt: new Date() });
    const result = await sendOutreach("follow_up", businessId, founder);
    assert.match(result.ok ? "" : result.error, /They answered/);
    assert.equal(sends, 0);
  });
});

describe("an address that bounced", () => {
  it("is not emailed until it changes", async () => {
    deliverImpl = async () => delivered("after-fix");
    await database.update(businesses).set({ bouncedEmail: "owner@shop.example" });
    const refused = await sendOutreach("first", businessId, founder);
    assert.match(refused.ok ? "" : refused.error, /bounced/);
    await database.update(businesses).set({ email: "new@shop.example" });
    assert.equal((await sendOutreach("first", businessId, founder)).ok, true);
  });
});

describe("one address, one business", () => {
  const otherLead = async (email: string) => {
    const [row] = await database
      .insert(businesses)
      .values({ slug: "shop-two", linkCode: "def456", businessName: "Moonrise Bakery", nameConfirmedBy: "runner", email, previewUrl: "https://two.preview.example", priceArm: 59, problemSummary: "the site is slow", stage: "preview_built" })
      .returning({ id: businesses.id });
    return row.id;
  };
  const errorOf = (result: Awaited<ReturnType<typeof sendOutreach>>) => (result.ok ? "" : result.error);

  beforeEach(() => {
    deliverImpl = async () => delivered(`sent-${Math.random()}`);
  });

  it("refuses a second lead at an address already emailed, and still follows up the first", async () => {
    assert.equal((await sendOutreach("first", businessId, founder)).ok, true);
    const second = await otherLead("Owner@Shop.example");
    assert.match(errorOf(await sendOutreach("first", second, founder)), /already got our email for another business/);
    assert.equal((await sendOutreach("follow_up", businessId, founder)).ok, true);
  });

  it("refuses an edited copy to an emailed address", async () => {
    await sendOutreach("first", businessId, founder);
    const second = await otherLead("fresh@two.example");
    const edits = { to: ["fresh@two.example"], cc: ["owner@shop.example"], bcc: [], subject: "Hi", body: "Hello 1 Main St, Los Angeles, CA. Reply no thanks to stop." };
    assert.match(errorOf(await sendOutreach("first", second, founder, undefined, edits)), /^owner@shop\.example already got/);
  });

  it("does not block the email a business asked for", async () => {
    await sendOutreach("first", businessId, founder);
    const second = await otherLead("owner@shop.example");
    await database.update(businesses).set({ source: "request" }).where(eq(businesses.id, second));
    assert.deepEqual(await sendOutreach("requested", second, founder), { ok: true, to: "owner@shop.example" });
  });
});

describe("an address that cannot receive mail", () => {
  beforeEach(() => {
    coldInboxes = [{ id: "cold", email: "brendan@getdefect.com", isSender: true }];
    deliverImpl = async () => delivered("never");
  });
  const refusal = async () => {
    const result = await sendOutreach("first", businessId, founder);
    assert.equal((await savedBusiness()).firstSentAt, null);
    return result.ok ? "" : result.error;
  };

  it("refuses a domain that does not exist", async () => {
    mxLookup = async () => Promise.reject(Object.assign(new Error("no such domain"), { code: "ENOTFOUND" }));
    assert.equal(await refusal(), "owner@shop.example can't receive email. Its domain has no mail server.");
  });

  it("refuses a domain that says it takes no mail", async () => {
    mxLookup = async () => [{ exchange: "", priority: 0 }];
    assert.match(await refusal(), /no mail server/);
  });

  it("asks to try again when the lookup itself fails", async () => {
    mxLookup = async () => Promise.reject(Object.assign(new Error("timeout"), { code: "ETIMEOUT" }));
    assert.match(await refusal(), /Couldn't check that owner@shop\.example can receive email/);
  });

  it("refuses something that is not an address", async () => {
    await database.update(businesses).set({ email: "owner at shop" }).where(eq(businesses.id, businessId));
    assert.equal(await refusal(), "owner at shop is not a valid email address.");
  });
});

/**
 * The sync cron runs every part every time and answers 500 when any part failed, so Vercel's cron view shows the failure.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

mock.module("server-only", {});
process.env.CRON_SECRET = "test-cron-secret";

let mail: { mailboxes: number; newMessages: number; errors: string[] };
let payments: { state: string };
let cancellations: { state: string };
let bots: { stopped: string[]; recovered: string[] } | Error;
let previews: { checked: number; gone: string[]; unreachable: number } | Error;
let spotChecks: { checked: number; skipped: number } | Error;
let leads: { added: number } | Error;
let mailRuns = 0;
let paymentRuns = 0;
mock.module("@/server/mail/sync", {
  namedExports: {
    syncMail: async () => {
      mailRuns += 1;
      return mail;
    },
  },
});
mock.module("@/server/integrations/stripe", {
  namedExports: {
    syncPayments: async () => {
      paymentRuns += 1;
      return payments;
    },
  },
});

mock.module("@/server/integrations/stripeCancellations", {
  namedExports: {
    syncCancellations: async () => cancellations,
  },
});

mock.module("@/server/bots/watch", {
  namedExports: {
    watchBots: async () => {
      if (bots instanceof Error) throw bots;
      return bots;
    },
  },
});

mock.module("@/server/leads/previewLiveness", {
  namedExports: {
    sweepPreviews: async () => {
      if (previews instanceof Error) throw previews;
      return previews;
    },
  },
});

mock.module("@/server/spotChecks", {
  namedExports: {
    skipGoneSpotChecks: async () => {
      if (spotChecks instanceof Error) throw spotChecks;
      return spotChecks;
    },
  },
});

mock.module("@/server/research", {
  namedExports: {
    topUpLeads: async () => {
      if (leads instanceof Error) throw leads;
      return leads;
    },
  },
});

const { GET } = await import("./route");
const call = () => GET(new Request("https://defect.tech/api/cron/sync", { headers: { Authorization: "Bearer test-cron-secret" } }));

beforeEach(() => {
  mail = { mailboxes: 1, newMessages: 0, errors: [] };
  payments = { state: "ok" };
  cancellations = { state: "ok" };
  bots = { stopped: [], recovered: [] };
  previews = { checked: 3, gone: [], unreachable: 0 };
  spotChecks = { checked: 2, skipped: 1 };
  leads = { added: 0 };
  mailRuns = 0;
  paymentRuns = 0;
});

describe("the sync cron status", () => {
  it("is 200 when every part worked", async () => {
    assert.equal((await call()).status, 200);
  });

  it("is 500 with the full body when a payments sync fails, and the mail part still ran", async () => {
    payments = { state: "error" };
    const response = await call();
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { mail, payments, cancellations, bots, previews, spotChecks, leads });
    assert.equal(mailRuns, 1);
    assert.equal(paymentRuns, 1);
  });

  it("is 500 when a mailbox fails", async () => {
    mail = { mailboxes: 1, newMessages: 0, errors: ["a@example.com: refused"] };
    assert.equal((await call()).status, 500);
  });

  it("is 500 when the cancellations sync fails", async () => {
    cancellations = { state: "error" };
    assert.equal((await call()).status, 500);
  });

  it("is 500 when the bot check-in watch fails, and the syncs still ran", async () => {
    bots = new Error("ADMIN_EMAILS is empty");
    const response = await call();
    assert.equal(response.status, 500);
    assert.deepEqual((await response.json()).bots, { error: "ADMIN_EMAILS is empty" });
    assert.equal(mailRuns, 1);
  });

  it("is 500 when the preview check fails, and the rest still ran", async () => {
    previews = new Error("the database is asleep");
    const response = await call();
    assert.equal(response.status, 500);
    assert.deepEqual((await response.json()).previews, { error: "the database is asleep" });
    assert.equal(mailRuns, 1);
  });

  it("is 500 when the spot check sweep fails, and the rest still ran", async () => {
    spotChecks = new Error("the database is asleep");
    const response = await call();
    assert.equal(response.status, 500);
    assert.deepEqual((await response.json()).spotChecks, { error: "the database is asleep" });
    assert.equal(mailRuns, 1);
  });

  it("is 500 when moving prospects into the leads fails, and the rest still ran", async () => {
    leads = new Error("the database is asleep");
    const response = await call();
    assert.equal(response.status, 500);
    assert.deepEqual((await response.json()).leads, { error: "the database is asleep" });
    assert.equal(mailRuns, 1);
  });

  it("stays 200 when payments are not configured", async () => {
    payments = { state: "not_configured" };
    cancellations = { state: "not_configured" };
    assert.equal((await call()).status, 200);
  });
});

/** A current client is sold nothing on the welcome page, and one whose plan ended can start a checkout again. */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "@/server/emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() } });
let checkoutsStarted = 0;
const realStripe = await import("@/server/integrations/stripe");
mock.module("@/server/integrations/stripe", {
  namedExports: { ...realStripe, recordEarlierPayment: async () => false, startWelcomeCheckout: async () => `secret_${++checkoutsStarted}` },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);

const { db } = await import("@/server/db/client");
const { businesses } = await import("@/server/db/schema");
const { recordEarlierPaymentAction, startCheckoutAction } = await import("./actions");
const { default: WelcomePage } = await import("./page");
const { default: SignedUpClient } = await import("@/components/welcome/SignedUpClient");

const database = await db();
const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000);

async function client(code: string, planEndsAt: Date | null) {
  await database.insert(businesses).values({ slug: code, linkCode: code, businessName: code, previewUrl: `https://${code}.example`, paidAt: yesterday(), planEndsAt });
}
await client("running", null);
await client("ended", yesterday());

const page = (code: string) => WelcomePage({ params: Promise.resolve({ code }) });

test("a current client sees that they're signed up, and can't start a second checkout", async () => {
  assert.equal((await page("running")).type, SignedUpClient);
  assert.equal(await recordEarlierPaymentAction("running"), true);
  await assert.rejects(startCheckoutAction("running"));
  assert.equal(checkoutsStarted, 0);
});

test("a client whose plan ended gets the plan page and can check out again", async () => {
  assert.notEqual((await page("ended")).type, SignedUpClient);
  assert.equal(await recordEarlierPaymentAction("ended"), false);
  assert.equal(await startCheckoutAction("ended"), "secret_1");
});

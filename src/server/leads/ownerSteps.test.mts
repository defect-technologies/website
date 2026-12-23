import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

let ours = false;
mock.module("../auth/insider", { namedExports: { isOurOwnVisit: async () => ours } });

const closeDatabase = await startEmptyTestDatabase();
const { recordOwnerStep } = await import("./ownerSteps");
const { funnelByArm } = await import("./businesses");
const { db } = await import("../db/client");
const { activity, businesses } = await import("../db/schema");
after(closeDatabase);

const lead = async (slug: string) =>
  (await (await db()).insert(businesses).values({ slug, linkCode: `code-${slug}`, businessName: slug, priceArm: 59 }).returning())[0];

test("an owner's step counts once a day and ours never counts", async () => {
  const [owner, founderOnly] = [await lead("owner"), await lead("founder")];
  await recordOwnerStep(owner, "welcomed");
  await recordOwnerStep(owner, "welcomed");
  await recordOwnerStep(owner, "triedToPay");
  ours = true;
  await recordOwnerStep(founderOnly, "welcomed");
  assert.equal((await (await db()).select().from(activity)).length, 2);
  const [arm] = await funnelByArm();
  assert.deepEqual({ leads: arm.leads, welcomed: arm.welcomed, triedToPay: arm.triedToPay }, { leads: 2, welcomed: 1, triedToPay: 1 });
});

import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

test("a lead without a price gets the niche's alternation once, and keeps it", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("../db/client");
  const { businesses } = await import("../db/schema");
  const { ensurePriceArm, armWithFewer } = await import("./priceArm");
  const database = await db();
  let n = 0;
  const lead = async (niche: string, priceArm: number | null) => {
    n += 1;
    const [row] = await database.insert(businesses).values({ slug: `arm-${n}`, linkCode: `armcode${n}`, businessName: `Lead ${n}`, niche, priceArm }).returning();
    return row;
  };

  assert.equal(armWithFewer([0, 0]), 59);
  assert.equal(armWithFewer([3, 2]), 79);

  await lead("barber", 59);
  await lead("barber", 59);
  await lead("barber", 79);
  await lead("florist", 79);
  const unpriced = await lead("barber", null);
  const first = await ensurePriceArm(unpriced);
  assert.equal(first.priceArm, 79);
  const again = await ensurePriceArm({ ...unpriced, priceArm: null });
  assert.equal(again.priceArm, 79);

  const florist = await ensurePriceArm(await lead("florist", null));
  assert.equal(florist.priceArm, 59);
  await closeDatabase();
});

import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", {});
/** One signed-up business, so the designer is owed one month's fee. */
mock.module("./work", { namedExports: { designerBusinesses: async () => [{ id: "b1", businessName: "Shop", paidAt: new Date(), earnedCents: 7900 }] } });

after(await startEmptyTestDatabase());
const { addDesigner, activeDesignerByEmail } = await import("./people");
const { ledgerOf, settleDesigner, undoDesignerPayment } = await import("./pay");

await addDesigner("Rio", "rio@example.com", "brendan@g.studio");
const rio = (await activeDesignerByEmail("rio@example.com"))!;

test("a stale amount records nothing", async () => {
  assert.equal(await settleDesigner(rio.id, 100, "brendan@g.studio"), null);
  assert.equal((await ledgerOf(rio.id)).payments.length, 0);
});

test("two presses at once record one payment, and undo makes it owed again", async () => {
  const results = await Promise.all([settleDesigner(rio.id, 7900, "a@x.test"), settleDesigner(rio.id, 7900, "b@x.test")]);
  const recorded = results.filter((payment) => payment !== null);
  assert.equal(recorded.length, 1);
  assert.equal((await ledgerOf(rio.id)).owedCents, 0);
  assert.ok(await undoDesignerPayment(recorded[0].id));
  assert.equal((await ledgerOf(rio.id)).owedCents, 7900);
  assert.equal(await undoDesignerPayment(recorded[0].id), null);
});

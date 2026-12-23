import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { FOUNDER_EMAILS } from "../../lib/founders";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", {});

after(await startEmptyTestDatabase());
const { addExpense, balances, settleMonth, undoSettlement } = await import("./expenses");

const [first] = FOUNDER_EMAILS;
await addExpense({ spentOn: "2026-09-10", item: "Domain", amountCents: 10000, paidBy: first, createdBy: first });
const september = async () => (await balances()).months.find((month) => month.month === "2026-09")!;

test("a month records only the amount that was shown, and an undone Zelle is owed again", async () => {
  assert.equal(await settleMonth("2026-09", first, 4000), null);
  const settlement = await settleMonth("2026-09", first, 5000);
  assert.ok(settlement);
  assert.equal((await september()).owed, null);
  assert.ok(await undoSettlement(settlement.id));
  assert.equal((await september()).owed?.amountCents, 5000);
});

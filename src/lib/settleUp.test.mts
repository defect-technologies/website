import assert from "node:assert/strict";
import { test } from "node:test";
import { monthlyBalances } from "./settleUp";

test("a recorded Zelle keeps its id, so it can be taken back", () => {
  const sent = [{ id: "zelle-1", month: "2026-09", from: "b", to: "a", amountCents: 500 }];
  const [month] = monthlyBalances(["a", "b"], [{ spentOn: "2026-09-02", amountCents: 1000, paidBy: "a" }], sent);
  assert.equal(month.sent[0].id, "zelle-1");
  assert.equal(month.owed, null);
});

/**
 * A bot's check-in counts whatever it sent with it.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkInFrom, ROUTINE_NAME_LIMIT, UNNAMED_ROUTINE } from "./heartbeat";

test("a correct heartbeat gives its routine name and no problem", () => {
  assert.deepEqual(checkInFrom({ routine: " Onboarding run " }), { routine: "Onboarding run", problem: null });
});

test("a name that is too long is cut, and the bot is told", () => {
  const long = `Onboarding run. ${"No paid lead needs an email. ".repeat(8)}`;
  const checkIn = checkInFrom({ routine: long });
  assert.equal(checkIn.routine.length, ROUTINE_NAME_LIMIT);
  assert.ok(long.startsWith(checkIn.routine));
  assert.match(checkIn.problem ?? "", /routine/);
});

test("a body with no usable name still counts", () => {
  for (const body of [null, {}, { routine: "" }, { routine: 7 }, { name: "Onboarding run" }, []]) {
    const checkIn = checkInFrom(body);
    assert.equal(checkIn.routine, UNNAMED_ROUTINE, JSON.stringify(body));
    assert.ok(checkIn.problem, JSON.stringify(body));
  }
});

test("a name sent as bare text is used", () => {
  assert.equal(checkInFrom("Onboarding run").routine, "Onboarding run");
});

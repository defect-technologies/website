/**
 * The evening email names the owners who still wait for an answer.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", {});
process.env.SITE_URL = "https://defect.tech";

const { digestEmail } = await import("./notify");

test("owners who wait for an answer get their own section and count toward what needs a founder", () => {
  const { subject, body } = digestEmail([], [], ["Sample Bakery", "Sample Barber"], "Today: nothing.");
  assert.match(subject, /2 things need you/);
  assert.match(body, /Waiting for your answer\n- Sample Bakery\n- Sample Barber\nhttps:\/\/defect\.tech\/admin\/inbox/);
  assert.doesNotMatch(body, /Nothing needs you/);
});

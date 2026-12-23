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

const bakery = { id: "bakery", businessName: "Sample Bakery" };
const barber = { id: "barber", businessName: "Sample Barber" };

test("owners who wait for an answer get their own section and count toward what needs a founder", () => {
  const { subject, body } = digestEmail([], [], [bakery, barber], "Today: nothing.");
  assert.match(subject, /2 things need you/);
  assert.match(body, /Waiting for your answer\n- Sample Bakery\n- Sample Barber\nhttps:\/\/defect\.tech\/admin\/inbox/);
  assert.doesNotMatch(body, /Nothing needs you/);
});

test("a business with an open client-waiting card is listed once", () => {
  const card = { flag: { id: "1", businessId: bakery.id, topic: "client-waiting", headline: "Sample Bakery replied", needs: "fix", fixer: "either" }, businessName: bakery.businessName };
  const { subject, body } = digestEmail([card as never], [], [bakery, barber], "Today: nothing.");
  assert.match(subject, /2 things need you/);
  assert.match(body, /Waiting for your answer\n- Sample Barber/);
  assert.equal(body.match(/Sample Bakery/g)?.length, 1);
});

/**
 * A build may correct the lead finder's guess at a name, never a name that a person wrote or confirmed.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { claim, closeDatabase, lead, leadNow, resetQueue } from "./queueTestSetup.mjs";

after(closeDatabase);
const { requestPreview } = await import("./jobs");
const { withBuildName } = await import("./naming");

beforeEach(resetQueue);

const named = async (id: string) => {
  const { businessName, nameConfirmedBy } = await leadNow(id);
  return [businessName, nameConfirmedBy];
};

test("a build's name replaces the lead finder's guess", async () => {
  const business = await lead({ businessName: "Main Street" });
  await withBuildName(business, "Arroyo Plumbing");
  assert.deepEqual(await named(business.id), ["Arroyo Plumbing", "runner"]);
});

test("a name a founder or the owner confirmed stays when a build reads another", async () => {
  for (const person of ["one@example.com", "owner"]) {
    const business = await lead({ businessName: "Southgate Veterinary Hospital", nameConfirmedBy: person });
    assert.equal((await withBuildName(business, "Drs Hoja")).businessName, "Southgate Veterinary Hospital");
    assert.deepEqual(await named(business.id), ["Southgate Veterinary Hospital", person]);
  }
});

test("the runner is given the name a person confirmed, and none when only a build has", async () => {
  for (const [person, expected] of [["one@example.com", "Arroyo Plumbing"], ["runner", ""]]) {
    await resetQueue();
    const business = await lead({ businessName: "Arroyo Plumbing", nameConfirmedBy: person });
    await requestPreview(business, "one@example.com", "");
    const claimed = (await claim()) as unknown as { lead: { confirmedName: string } };
    assert.equal(claimed.lead.confirmedName, expected);
  }
});

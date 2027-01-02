/**
 * Nobody is recorded in the portal or the editor until they say yes, and a no takes it back.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "phc_test";
process.env.SITE_URL = "https://defect.tech";

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("../db/client");
const { activity } = await import("../db/schema");
const { addClientSite } = await import("../sites/clientSites");
const { addSiteEditor } = await import("../sites/siteEditors");
const { ownsASite, recordingChoice, saveRecordingChoice } = await import("./recordingChoice");
const { editorRecording } = await import("../sites/editorRecording");

const OWNER = "owner@acme.example";
const EDITOR = "editor@acme.example";
const site = (await addClientSite({ slug: "acme", ownerEmail: OWNER, url: "https://acme.example", businessId: null, createdBy: "test" }))!;
await addSiteEditor(site, EDITOR, "test");

test("the editor is recorded only between a yes and a no, and every answer is kept", async () => {
  assert.deepEqual([await recordingChoice(OWNER), await editorRecording(site, OWNER)], ["unasked", null]);
  await saveRecordingChoice(OWNER, "agreed");
  assert.deepEqual(await editorRecording(site, "Owner@Acme.example"), { token: "phc_test", host: "https://defect.tech/relay" });
  await saveRecordingChoice(OWNER, "declined");
  assert.deepEqual([await recordingChoice(OWNER), await editorRecording(site, OWNER)], ["declined", null]);
  assert.equal((await (await db()).select().from(activity)).length, 2);
});

test("an invited editor is never asked or recorded", async () => {
  assert.deepEqual([await ownsASite(OWNER), await ownsASite(EDITOR)], [true, false]);
  await saveRecordingChoice(EDITOR, "agreed");
  assert.equal(await editorRecording(site, EDITOR), null);
});

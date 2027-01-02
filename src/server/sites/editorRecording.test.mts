import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });
process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "phc_test";
process.env.SITE_URL = "https://defect.tech";
const { editorRecording } = await import("./editorRecording");

test("the editor is recorded for the site's owner, and not for an editor they invited", () => {
  const site = { ownerEmail: "owner@acme.example" };
  assert.deepEqual(editorRecording(site, "Owner@Acme.example"), { token: "phc_test", host: "https://defect.tech/relay" });
  assert.equal(editorRecording(site, "editor@acme.example"), null);
});

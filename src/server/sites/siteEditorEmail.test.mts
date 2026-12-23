import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", {});
const sent: { to: string; subject: string; text: string }[] = [];
let failure: Error | null = null;
mock.module("../editor/linkSender", {
  namedExports: {
    emailReady: () => true,
    sendPlainEmail: async (email: (typeof sent)[number]) => {
      if (failure) throw failure;
      sent.push(email);
    },
  },
});

test("a new editor is emailed once, and a failed email still adds them", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { db } = await import("../db/client");
  const { activity, clientSites } = await import("../db/schema");
  const { addEditorAndRecord, removeEditorAndRecord } = await import("./siteEditors");
  const database = await db();
  const [site] = await database.insert(clientSites).values({ slug: "poppy", url: "https://poppy.example.com", ownerEmail: "owner@example.com", createdBy: "test" }).returning();

  assert.equal(await addEditorAndRecord(site, "Helper@Example.com", "owner@example.com"), "added");
  assert.equal(await addEditorAndRecord(site, "helper@example.com", "owner@example.com"), "already-editor");
  assert.deepEqual(sent.map((email) => [email.to, email.subject]), [["helper@example.com", "You can now edit poppy.example.com"]]);
  assert.match(sent[0].text, /owner@example\.com added you[\s\S]*https:\/\/defect\.tech\/portal\/sign-in/);

  assert.equal(await removeEditorAndRecord(site, "helper@example.com", "owner@example.com"), true);
  assert.equal(await addEditorAndRecord(site, "helper@example.com", "owner@example.com"), "added");
  assert.equal(sent.length, 1);

  failure = new Error("sender down");
  assert.equal(await addEditorAndRecord(site, "second@example.com", "owner@example.com"), "added");
  assert.ok((await database.select().from(activity)).some((entry) => entry.action === "editor email failed"));
  await closeDatabase();
});

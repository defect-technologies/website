/**
 * Only a site's signed-in owner can start its launch or send its domain to be connected.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
const cookieJar = new Map<string, string>();
mock.module("server-only", { namedExports: {} });
mock.module("next/headers", {
  namedExports: {
    cookies: async () => ({
      get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
      set: (name: string, value: string) => void cookieJar.set(name, value),
      delete: (name: string) => void cookieJar.delete(name),
    }),
  },
});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation", {
  namedExports: {
    redirect: (url: string) => {
      throw Object.assign(new Error(`Redirected to ${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("../db/client");
const { businesses, previewJobs } = await import("../db/schema");
const { addClientSite } = await import("../sites/clientSites");
const { addSiteEditor } = await import("../sites/siteEditors");
const { signInWithGoogle } = await import("./accounts");
const { approvePreviewAction, connectDomainAction } = await import("@/app/portal/actions");
const database = await db();

const [bakery] = await database.insert(businesses).values({ businessName: "Bakery", slug: "bakery", linkCode: "bakery", previewUrl: "https://bakery.vercel.app", paidAt: new Date() } as never).returning();
const site = (await addClientSite({ slug: "bakery", ownerEmail: "owner@bakery.example", url: "https://bakery.vercel.app", businessId: bakery.id, createdBy: "test" }))!;
await addClientSite({ slug: "garage", ownerEmail: "owner@garage.example", url: "https://garage.example", businessId: null, createdBy: "test" });
await addSiteEditor(site, "editor@bakery.example", "test");

beforeEach(() => cookieJar.clear());

const form = () => {
  const data = new FormData();
  data.set("site", "bakery");
  return data;
};

const visitors: [string, string | null][] = [
  ["nobody", null],
  ["another client", "owner@garage.example"],
  ["an editor of the site", "editor@bakery.example"],
];

for (const [who, email] of visitors) {
  test(`${who} is redirected and queues nothing`, async () => {
    if (email) assert.equal(await signInWithGoogle(email), true);
    for (const action of [approvePreviewAction, connectDomainAction]) await assert.rejects(action(form()), /Redirected to/);
    assert.deepEqual(await database.select().from(previewJobs), []);
  });
}

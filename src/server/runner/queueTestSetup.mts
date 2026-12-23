/** What the queue's tests share: an empty database, founders' emails caught, and short ways to queue, claim and report. */
import { mock } from "node:test";
import type { Flag } from "../db/schema";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

export const alerts: Flag[] = [];

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module(new URL("../flags/notify.ts", import.meta.url).href, {
  namedExports: { alertFounders: async (flag: Flag) => void alerts.push(flag), emailFounders: async () => {} },
});
mock.module(new URL("../sites/siteKeys.ts", import.meta.url).href, {
  namedExports: { siteSecret: (slug: string) => (slug.startsWith("keyless") ? "" : "test-site-key"), signSiteToken: async () => null, verifySiteToken: async () => null, canSignSiteTokens: () => true },
});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

export const closeDatabase = await startEmptyTestDatabase();
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, designBoards, flags, previewJobs, previewReviews, spotChecks } = await import("../db/schema");
const { claimNext, reportDone } = await import("./api");
const { updateRunnerSettings } = await import("./settings");
const { DEFAULT_RUNNER_SETTINGS } = await import("@/lib/previewJobs");

export const database = await db();

export async function resetQueue() {
  alerts.length = 0;
  // Every table that points at a job goes first. A finished build is picked for a spot check by chance.
  await database.delete(designBoards);
  await database.delete(spotChecks);
  await database.delete(previewReviews);
  await database.delete(previewJobs);
  await database.delete(flags);
  // Earlier tests' leads stay, out of the runner's reach, since the activity log points at them.
  await database.update(businesses).set({ stage: "lost" });
  await updateRunnerSettings({ ...DEFAULT_RUNNER_SETTINGS, designBoards: false, autoQueue: false }, "one@example.com");
}

let made = 0;
export async function lead(fields: Record<string, unknown> = {}) {
  made += 1;
  const slug = `${fields.slug ?? "queue"}-${made}`;
  const [row] = await database
    .insert(businesses)
    .values({ businessName: `Lead ${made}`, linkCode: slug, website: `https://${slug}.example`, email: `owner@${slug}.example`, ...fields, slug } as never)
    .returning();
  return row;
}

export const leadNow = async (id: string) => (await database.select().from(businesses).where(eq(businesses.id, id)))[0]!;

export const jobsOf = async (businessId: string) => (await database.select().from(previewJobs).where(eq(previewJobs.businessId, businessId))).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

export const openFlags = async () => (await database.select().from(flags)).filter((flag) => flag.status === "open");

type Claim = { job: { id: string; note: string; kind: string }; lead: { id: string }; board?: unknown; boards?: boolean };

export function poll(runner = "runner-1") {
  return claimNext({ name: runner } as never, new Request(`https://defect.tech/api/runner/next?runner=${runner}&can=launch&kit=0.21.0`));
}

export async function claim(runner = "runner-1"): Promise<Claim> {
  const answer = await poll(runner);
  if (answer instanceof Response) throw new Error(`Nothing to claim: ${answer.headers.get("X-Runner-Reason")}`);
  return answer as Claim;
}

let built = 0;
export const newPreview = () => `https://acme-${(built += 1)}abc.preview.defect.tech`;

export const succeed = (jobId: string, previewUrl = newPreview()) => reportDone(jobId, { status: "done", business: undefined, previewUrl });
export const fail = (jobId: string, fault?: "machine") => reportDone(jobId, { status: "failed", business: undefined, logTail: "error: the build stopped", fault });

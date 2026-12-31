/** Taking the live site of a test off the web, when a founder asks. */
import "server-only";
import { isTest } from "@/lib/testBusiness";
import { record } from "../activity";
import type { Business } from "../db/schema";
import { deleteProject, productionSite } from "../integrations/vercel";
import { activeJobFor } from "../runner/jobs";
import { updateBusiness } from "./businesses";
import type { Removal } from "./retention";

const refuse = (error: string): Removal => ({ ok: false, error });

/** The name promote.mjs gives the project of a launched site. */
const projectNameOf = (business: Business) => `site-${business.slug}`;

/** Deletes the project a test launched into, only when it carries that test's own name. One already gone in Vercel counts as deleted. */
async function deleteOwnProject(business: Business): Promise<Removal> {
  const site = await productionSite(business.vercelProjectId).catch(() => "unknown" as const);
  if (site === null) return { ok: true };
  if (site === "unknown") return refuse("Vercel didn't answer, so nothing was taken down. Try again in a minute.");
  if (site.name !== projectNameOf(business)) return refuse(`The saved project is "${site.name}", which isn't this test's own, so nothing was taken down.`);
  const deletion = await deleteProject(business.vercelProjectId);
  if (deletion.state === "ok") return { ok: true };
  return refuse(deletion.state === "error" ? `Vercel didn't delete the site: ${deletion.message}` : `The site can't be deleted: ${deletion.needs.join(" and ")} isn't set on this server.`);
}

/** Takes a test's live site down. The test and its preview stay, so it can be launched again or deleted. */
export async function takeDownTest(business: Business, founder: string): Promise<Removal> {
  if (!isTest(business)) return refuse("Only the site of a test can be taken down here.");
  if (!business.vercelProjectId) return refuse("This test has no live site.");
  if (await activeJobFor(business.id)) return refuse("A build or launch is under way for this test. Take the site down once it finishes.");
  const deletion = await deleteOwnProject(business);
  if (!deletion.ok) return deletion;
  await updateBusiness(business.id, { vercelProjectId: "", siteUrl: "", launchedAt: null });
  await record(founder, "took down the test site", { businessId: business.id, detail: business.siteUrl });
  return { ok: true };
}

/** Test businesses: made by a founder to try the flow from a request to a live site, with no real business, payment or email. */
import "server-only";
import { PRICE_ARMS } from "@/lib/stages";
import { STUDIO_DOMAIN } from "@/lib/coldSender";
import { isTest, TEST_SOURCE, testName } from "@/lib/testBusiness";
import { record } from "../activity";
import { db } from "../db/client";
import { businesses, type Business } from "../db/schema";
import { launchBlocker, requestPreview } from "../runner/jobs";
import { newLinkCode, uniqueSlug } from "./import";

export type TestBusinessInput = { name: string; website: string; note: string };

const NO_WEBSITE_BRIEF = "A made-up business, for a test of how we build websites. Invent nothing that a visitor could take for a real person, address, phone number or review.";

/**
 * Makes a test business and queues its build. This is the only place that writes the test mark, and nothing changes the
 * source of a business afterwards. It launches at a free address of ours, never at the domain of the website given here.
 */
export async function createTestBusiness({ name, website, note }: TestBusinessInput, founder: string): Promise<Business> {
  const database = await db();
  const taken = new Set((await database.select({ slug: businesses.slug }).from(businesses)).map((row) => row.slug));
  const slug = uniqueSlug(`test ${name}`, taken);
  const [business] = await database
    .insert(businesses)
    .values({
      slug,
      linkCode: newLinkCode(),
      businessName: testName(name),
      nameConfirmedBy: founder,
      website,
      brief: website ? "" : note || NO_WEBSITE_BRIEF,
      launchDomain: `${slug}.${STUDIO_DOMAIN}`,
      source: TEST_SOURCE,
      priceArm: PRICE_ARMS[0],
      foundDate: new Date().toISOString().slice(0, 10),
      note: `A test business, made by ${founder}.`,
    })
    .returning();
  await record(founder, "made a test business", { businessId: business.id, detail: website });
  await requestPreview(business, founder, note);
  return business;
}

/**
 * Why a founder can't launch this site yet, or null. A test launches without a payment. Everyone else, and every
 * launch that a founder did not start, is held to launchBlocker.
 */
export function founderLaunchBlocker(business: Business): string | null {
  if (!isTest(business)) return launchBlocker(business);
  return business.previewUrl ? null : "This test has no built preview to launch yet.";
}

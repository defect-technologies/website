/** Deleting one unpaid business and everything kept about it, when a founder asks. */
import "server-only";
import { del, list } from "@vercel/blob";
import { and, eq, inArray, isNull, like, ne, or, sql } from "drizzle-orm";
import { websiteKey } from "@/lib/ownedDomain";
import { ERASED_STEP } from "@/lib/previewJobs";
import { isTest } from "@/lib/testBusiness";
import { record } from "../activity";
import { raiseFlag } from "../bots/flags";
import { boardFolder, repairFolder } from "../boards/pictures";
import { db } from "../db/client";
import {
  activity,
  brandFiles,
  businesses,
  clientSites,
  criticAnswers,
  designBoards,
  designerClaims,
  doNotContact,
  flags,
  fontBans,
  inboundRequests,
  inspoPhotos,
  messages,
  previewJobs,
  previewReviews,
  prospects,
  spotChecks,
  tasteLessons,
  type Business,
} from "../db/schema";
import { env } from "../env";
import { productionSite } from "../integrations/vercel";
import { domainOf } from "../mail/mime";
import { contactKeys } from "./contactKeys";
import { isClientLead, previewAddresses, removePreview, type Removal } from "./retention";

const CLIENT_REFUSAL = "They're a client or have been one, and tax records have to be kept, so remove their data by hand.";
const BUILDING_REFUSAL = "A build is running for them. Delete the business once it finishes.";

async function buildIsRunning(businessId: string): Promise<boolean> {
  const [job] = await (await db())
    .select({ id: previewJobs.id })
    .from(previewJobs)
    .where(and(eq(previewJobs.businessId, businessId), inArray(previewJobs.status, ["claimed", "running"])));
  return Boolean(job);
}

/** Takes their waiting builds out of the queue, so no runner starts one while their previews and files are deleted. */
async function cancelWaitingBuilds(businessId: string) {
  await (await db())
    .update(previewJobs)
    .set({ status: "failed", step: ERASED_STEP, finishedAt: new Date() })
    .where(and(eq(previewJobs.businessId, businessId), eq(previewJobs.status, "queued")));
}

/** A launched test's site is a project of its own in Vercel. The business is the only record of it, so the site goes first. */
async function launchedTestRefusal(business: Business): Promise<string | null> {
  if (!isTest(business) || !business.vercelProjectId) return null;
  const site = await productionSite(business.vercelProjectId).catch(() => "unknown" as const);
  if (site === null) return null;
  if (site === "unknown") return "Vercel didn't say whether this test's site is still live. Try again in a minute.";
  return `This test's site is still live. Delete the project "${site.name}" in Vercel first, then delete the business here.`;
}

/** Why they can't be deleted, or null once nothing of theirs can start building. */
async function refusal(business: Business): Promise<string | null> {
  const businessId = business.id;
  if (await isClientLead(businessId)) return CLIENT_REFUSAL;
  const live = await launchedTestRefusal(business);
  if (live) return live;
  await cancelWaitingBuilds(businessId);
  return (await buildIsRunning(businessId)) ? BUILDING_REFUSAL : null;
}

async function deletePreviewsOf(business: Business, founder: string): Promise<Removal> {
  if (!(await previewAddresses(business)).length) return { ok: true };
  return removePreview(business, founder, "A founder deleted the business.");
}

/** The files the database names: their artwork, inspo photos and saved email attachments. */
async function namedFiles(businessId: string, theirInbound: InboundOfTheirs): Promise<string[]> {
  const database = await db();
  const [brand, inspo, mail, inbound] = await Promise.all([
    database.select({ url: brandFiles.url }).from(brandFiles).where(eq(brandFiles.businessId, businessId)),
    database.select({ url: inspoPhotos.url }).from(inspoPhotos).where(eq(inspoPhotos.businessId, businessId)),
    database.select({ attachments: messages.attachments }).from(messages).where(eq(messages.businessId, businessId)),
    database.select({ attachments: inboundRequests.attachments }).from(inboundRequests).where(theirInbound),
  ]);
  const attached = [...mail, ...inbound].flatMap((row) => row.attachments.map((attachment) => attachment.savedUrl ?? ""));
  return [...brand, ...inspo].map((row) => row.url).concat(attached).filter(Boolean);
}

async function filesIn(folder: string, token: string): Promise<string[]> {
  const urls: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: folder, cursor, token });
    urls.push(...page.blobs.map((blob) => blob.url));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return urls;
}

/** Deletes their files from our store: the named ones, and every board and repair picture in their folders. */
async function deleteFiles(businessId: string, theirInbound: InboundOfTheirs): Promise<Removal> {
  const named = await namedFiles(businessId, theirInbound);
  const token = env.brandFilesToken();
  // Nothing can have been stored without the token, unless it was taken away since.
  if (!token) return named.length ? { ok: false, error: "Their files can't be deleted: BRAND_FILES_READ_WRITE_TOKEN isn't set on this server." } : { ok: true };
  try {
    const pictures = [...(await filesIn(boardFolder(businessId), token)), ...(await filesIn(repairFolder(businessId), token))];
    const urls = [...named, ...pictures];
    if (urls.length) await del(urls, { token });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `Their files weren't deleted: ${(error as Error).message}` };
  }
}

/** Every address they are known by: the lead's own, and each one a person wrote to us from. */
async function addressesOf(business: Business): Promise<string[]> {
  const written = await (await db())
    .select({ from: messages.fromAddress })
    .from(messages)
    .where(and(eq(messages.businessId, business.id), eq(messages.direction, "in"), ne(messages.kind, "automatic")));
  const all = [business.email, business.ownerEmail, ...written.map((message) => message.from)];
  return [...new Set(all.map((address) => address.trim().toLowerCase()).filter(Boolean))];
}

/** Their addresses that no other business or client uses, so mail filed under no business is safely theirs. */
async function addressesOnlyTheirs(businessId: string, addresses: string[]): Promise<string[]> {
  if (!addresses.length) return [];
  const database = await db();
  const [others, sites] = await Promise.all([
    database
      .select({ email: businesses.email, ownerEmail: businesses.ownerEmail })
      .from(businesses)
      .where(and(ne(businesses.id, businessId), or(inArray(sql`lower(${businesses.email})`, addresses), inArray(sql`lower(${businesses.ownerEmail})`, addresses)))),
    database
      .select({ ownerEmail: clientSites.ownerEmail })
      .from(clientSites)
      .where(and(sql`${clientSites.businessId} is distinct from ${businessId}`, inArray(sql`lower(${clientSites.ownerEmail})`, addresses))),
  ]);
  const shared = new Set([...others.flatMap((row) => [row.email, row.ownerEmail]), ...sites.map((row) => row.ownerEmail)].map((address) => address.toLowerCase()));
  return addresses.filter((address) => !shared.has(address));
}

/** Their inbound rows: the ones filed under them, and the unfiled ones (held, or mail to hello@) from an address only they use. */
function inboundOf(businessId: string, ownAddresses: string[]) {
  const fromThem = ownAddresses.length ? inArray(sql`lower(${inboundRequests.email})`, ownAddresses) : sql`false`;
  return or(eq(inboundRequests.businessId, businessId), and(isNull(inboundRequests.businessId), fromThem));
}

type InboundOfTheirs = ReturnType<typeof inboundOf>;

/** A test's website may be a real business's, which asked for nothing and can still be found and emailed. */
function blockedKeys(business: Business, addresses: string[]) {
  if (isTest(business)) return [];
  const { website, placeId } = business;
  const contacts = [{ email: business.email, website, placeId }, ...addresses.map((email) => ({ email }))];
  return [...new Set(contacts.flatMap(contactKeys))].map((domain) => ({ domain, reason: "asked to be deleted" }));
}

type Transaction = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];
type Audited = { id: string; placeId: string | null; website: string; businessId: string | null };

/** The same Google place, or the same website (never a bare shared domain) on a row no other lead owns. */
function isTheirs(row: Audited, business: Business): boolean {
  if (business.placeId && row.placeId === business.placeId) return true;
  const key = websiteKey(business.website);
  const ownedByAnother = row.businessId !== null && row.businessId !== business.id;
  return Boolean(key) && !ownedByAnother && websiteKey(row.website) === key;
}

/** Deletes their audited rows, and unlinks a row that was pointed at this lead by mistake. */
async function eraseProspects(transaction: Transaction, business: Business) {
  const domain = domainOf(business.website);
  const candidates = await transaction
    .select({ id: prospects.id, placeId: prospects.placeId, website: prospects.website, businessId: prospects.businessId })
    .from(prospects)
    .where(or(eq(prospects.businessId, business.id), business.placeId ? eq(prospects.placeId, business.placeId) : undefined, domain ? eq(prospects.domain, domain) : undefined));
  const theirs = candidates.filter((row) => isTheirs(row, business)).map((row) => row.id);
  if (theirs.length) await transaction.delete(prospects).where(inArray(prospects.id, theirs));
  await transaction.update(prospects).set({ businessId: null }).where(eq(prospects.businessId, business.id));
}

/** Rows that stay but must stop pointing at what is about to go. */
async function unlink(transaction: Transaction, businessId: string) {
  const theirBoards = transaction.select({ id: designBoards.id }).from(designBoards).where(eq(designBoards.businessId, businessId));
  const theirFlags = transaction.select({ id: flags.id }).from(flags).where(eq(flags.businessId, businessId));
  await transaction.update(fontBans).set({ boardId: null }).where(inArray(fontBans.boardId, theirBoards));
  await transaction.update(tasteLessons).set({ sourceBusinessId: null }).where(eq(tasteLessons.sourceBusinessId, businessId));
  await transaction.update(inboundRequests).set({ flagId: null }).where(inArray(inboundRequests.flagId, theirFlags));
}

const wordsOf = (detail: string) => detail.toLowerCase().split(/[\s()<>:;,"]+/).map((word) => word.replace(/\.+$/, ""));

/** Activity filed under no business that names one of their addresses, such as how an email to hello@ was sorted. */
async function eraseUnfiledActivity(transaction: Transaction, ownAddresses: string[]) {
  if (!ownAddresses.length) return;
  const mentions = or(...ownAddresses.map((address) => like(sql`lower(${activity.detail})`, `%${address}%`)));
  const candidates = await transaction.select({ id: activity.id, detail: activity.detail }).from(activity).where(and(isNull(activity.businessId), mentions));
  const theirs = candidates.filter((row) => wordsOf(row.detail).some((word) => ownAddresses.includes(word))).map((row) => row.id);
  if (theirs.length) await transaction.delete(activity).where(inArray(activity.id, theirs));
}

/** Deletes their inbound rows, and the cards filed under no business that those emails raised. */
async function eraseInbound(transaction: Transaction, theirInbound: InboundOfTheirs) {
  const removed = await transaction.delete(inboundRequests).where(theirInbound).returning({ flagId: inboundRequests.flagId });
  const raised = removed.flatMap((row) => row.flagId ?? []);
  if (raised.length) await transaction.delete(flags).where(and(inArray(flags.id, raised), isNull(flags.businessId)));
}

/** Tables that hold one business's rows, in an order their foreign keys allow. */
const ROWS_OF_A_BUSINESS = [criticAnswers, spotChecks, previewReviews, designBoards, designerClaims, brandFiles, inspoPhotos, messages, flags, activity] as const;

async function eraseRows(business: Business, addresses: string[], ownAddresses: string[]) {
  const keys = blockedKeys(business, addresses);
  await (await db()).transaction(async (transaction) => {
    if (keys.length) await transaction.insert(doNotContact).values(keys).onConflictDoNothing();
    await eraseInbound(transaction, inboundOf(business.id, ownAddresses));
    await eraseUnfiledActivity(transaction, ownAddresses);
    await unlink(transaction, business.id);
    for (const table of ROWS_OF_A_BUSINESS) await transaction.delete(table).where(eq(table.businessId, business.id));
    if (!isTest(business)) await eraseProspects(transaction, business);
    await transaction.delete(previewJobs).where(eq(previewJobs.businessId, business.id));
    await transaction.delete(businesses).where(eq(businesses.id, business.id));
  });
}

/** The build computer keeps its own copy of their site, which only a command run there removes. */
async function askForBuildComputerCleanup(slug: string) {
  await raiseFlag("runner", null, {
    headline: "Delete a removed business's files from the build computer",
    needs: "fix",
    fixer: "boris",
    topic: "other",
    urgent: false,
    options: [],
    link: new URL(`/admin/pipeline?erased=${slug}`, env.siteUrl()).toString(),
    ask: "Run the erase command in the details on the build computer.",
    details: `sudo -iu defect bash -c 'set -a; . /etc/defect-runner.env; set +a; cd ~/defect-tech/engine && python3 ops/erase_lead.py ${slug} --yes'`,
  });
}

/**
 * Previews and files go first, because a failure there leaves every row in place and the founder can press again. The
 * do-not-contact keys stay, so a later search does not collect the business again.
 */
export async function eraseBusiness(business: Business, founder: string): Promise<Removal> {
  const refused = await refusal(business);
  if (refused) return { ok: false, error: refused };
  const previews = await deletePreviewsOf(business, founder);
  if (!previews.ok) return previews;
  const addresses = await addressesOf(business);
  const ownAddresses = await addressesOnlyTheirs(business.id, addresses);
  const files = await deleteFiles(business.id, inboundOf(business.id, ownAddresses));
  if (!files.ok) return files;
  await eraseRows(business, addresses, ownAddresses);
  await record(founder, "erased a business", { detail: business.id });
  await askForBuildComputerCleanup(business.slug);
  return { ok: true };
}

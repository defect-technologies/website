import "server-only";
import { and, asc, desc, eq, ilike, inArray, ne, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { siteOnlineUntil } from "@/lib/cancellation";
import { BOT_LABEL, canMove, ownerOfStage, type Bot } from "@/lib/bots";
import { STAGES, type Stage } from "@/lib/stages";
import { isTest } from "@/lib/testBusiness";
import { record } from "../activity";
import { db } from "../db/client";
import { activity, businesses, messages, type Business, type BotKey } from "../db/schema";
import { brandFilesFor } from "../leads/brandFiles";
import { businessById, optOut, updateBusiness } from "../leads/businesses";
import { domainFacts, launchDomainOf } from "../integrations/domain";
import { pendingOneClick } from "../integrations/oneClickDns";
import { BOT_READ_FRESH_MS, syncMailIfStale } from "../mail/sync";
import { callLink, previewLink, welcomeLink } from "../outreach/compose";
import { actorOf, BotError } from "./http";
import { buildAndLaunchState } from "./sites";
import { editorEmailsOfBusiness } from "../sites/siteEditors";
import { mailCheck } from "../sites/domainCare";
import { notTest } from "../leads/testMark";

const NOTE_ACTIONS = ["note", "handoff note"];

/** What a bot sees of a lead. Stripe IDs and internal codes stay out. */
function leadView(lead: Business) {
  return {
    id: lead.id,
    slug: lead.slug,
    businessName: lead.businessName,
    website: lead.website,
    email: lead.email,
    ownerEmail: lead.ownerEmail,
    ownerFirstName: lead.ownerFirstName,
    stage: lead.stage,
    priceArm: lead.priceArm,
    plan: lead.plan,
    /** The link to put in emails: counts the click and forwards to previewUrl. */
    previewLink: lead.previewUrl ? previewLink(lead) : "",
    previewUrl: lead.previewUrl,
    /** The owner's welcome page: how it works, what's included, and checkout. Send it when they want to go ahead. */
    welcomeLink: welcomeLink(lead),
    /** Send it when the owner wants to talk: it opens Brendan's booking page. */
    callLink: callLink(),
    siteUrl: lead.siteUrl,
    /** Set by a founder when the site launches somewhere other than the old website's domain. */
    launchDomain: lead.launchDomain,
    problem: lead.emailProblem || lead.problemSummary,
    note: lead.note,
    /** A founder answers this business themselves: POST /leads/:id/reply refuses it. */
    founderAnswers: lead.founderAnswers,
    firstSentAt: lead.firstSentAt,
    clickedAt: lead.clickedAt,
    repliedAt: lead.repliedAt,
    paidAt: lead.paidAt,
    launchedAt: lead.launchedAt,
    /** When they cancelled their plan, or null while it runs. */
    cancelledAt: lead.cancelledAt,
    /** When the cancelled plan ends or ended. After it, their site is not changed. */
    planEndsAt: lead.planEndsAt,
    /** The earliest day their website may go offline. */
    siteOnlineUntil: siteOnlineUntil(lead),
  };
}

export const LeadQuery = z.object({
  stage: z.enum(STAGES).optional(),
  email: z.string().trim().toLowerCase().max(200).optional(),
  q: z.string().trim().max(100).optional(),
  /** Only leads whose latest email is from a person there. */
  waiting: z.stringbool().optional(),
});

function visibleStages(key: BotKey, stage?: Stage): Stage[] {
  if (!stage) return key.stages;
  if (!key.stages.includes(stage)) throw new BotError(403, `Leads at stage ${stage} belong to another bot. Yours are: ${key.stages.join(", ")}.`);
  return [stage];
}

function searchClause({ email, q }: z.infer<typeof LeadQuery>) {
  const byEmail = email ? or(eq(businesses.email, email), eq(businesses.ownerEmail, email)) : undefined;
  const like = q ? `%${q}%` : "";
  const byText = q
    ? or(ilike(businesses.email, like), ilike(businesses.ownerEmail, like), ilike(businesses.businessName, like), ilike(businesses.website, like), ilike(businesses.slug, like))
    : undefined;
  return and(byEmail, byText);
}

const latestByAPersonIsTheirs = sql`(select ${messages.direction} from ${messages} where ${messages.businessId} = ${businesses.id} and ${ne(messages.kind, "automatic")} order by ${messages.at} desc limit 1) = 'in'`;

/**
 * For a sender search, which other bot owns any match this key can't see, so a bot
 * can tell "another bot's lead" from "no lead at all". Only the owner and stage leave.
 */
async function ownedElsewhere(key: BotKey, query: z.infer<typeof LeadQuery>) {
  if (!query.email && !query.q) return [];
  const rows = await (await db())
    .select({ stage: businesses.stage })
    .from(businesses)
    .where(and(notInArray(businesses.stage, key.stages), searchClause(query), notTest))
    .limit(20);
  return rows.map(({ stage }) => {
    const owner = ownerOfStage(stage);
    return { stage, ownedBy: owner ? BOT_LABEL[owner] : "nobody: this sender opted out, never email them" };
  });
}

export async function listLeads(key: BotKey, query: z.infer<typeof LeadQuery>) {
  await syncMailIfStale(BOT_READ_FRESH_MS);
  const [rows, elsewhere] = await Promise.all([
    (await db())
      .select()
      .from(businesses)
      .where(and(inArray(businesses.stage, visibleStages(key, query.stage)), searchClause(query), notTest, query.waiting ? latestByAPersonIsTheirs : undefined))
      .orderBy(desc(businesses.updatedAt))
      .limit(100),
    ownedElsewhere(key, query),
  ]);
  return { leads: rows.map((row) => leadView(row)), ownedByOtherBots: elsewhere };
}

/** The lead, if it exists and sits in one of this bot's stages. A test is no lead to a bot, as in its lists. */
export async function ownedLead(key: BotKey, id: string): Promise<Business> {
  const lead = await businessById(id);
  if (!lead || isTest(lead)) throw new BotError(404, "No lead has that ID.");
  if (!key.stages.includes(lead.stage)) throw new BotError(403, `This lead is at stage ${lead.stage}, which belongs to another bot. Leave it alone.`);
  return lead;
}

/** The launch as the bot may offer it: no records or one-click route while moving the domain would disturb their email. */
async function offeredLaunch(lead: Business, dnsHost: string | null, launch: Awaited<ReturnType<typeof buildAndLaunchState>>["launch"]) {
  if (!launch) return launch;
  const domain = launchDomainOf(lead);
  const unconnected = Boolean(domain && launch.records.length && !launch.domainConnected);
  const check = unconnected ? await mailCheck(lead, domain!) : "safe";
  if (check !== "safe") return { ...launch, emailCheck: check, records: [], oneClickAt: null };
  const oneClick = await pendingOneClick(domain, dnsHost, launch);
  return { ...launch, emailCheck: check, oneClickAt: oneClick?.provider ?? null };
}

export async function leadDetail(key: BotKey, id: string) {
  const lead = await ownedLead(key, id);
  const database = await db();
  const [thread, history, domain] = await Promise.all([
    database
      .select({ direction: messages.direction, from: messages.fromAddress, to: messages.toAddress, subject: messages.subject, body: messages.body, at: messages.at, kind: messages.kind, senderCheck: messages.senderCheck, attachments: messages.attachments })
      .from(messages)
      .where(eq(messages.businessId, id))
      .orderBy(asc(messages.at)),
    database.select().from(activity).where(eq(activity.businessId, id)).orderBy(desc(activity.at)).limit(50),
    domainFacts(lead.website),
  ]);
  const notes = history.filter((entry) => NOTE_ACTIONS.includes(entry.action)).map(({ at, actor, action, detail }) => ({ at, by: actor, handoff: action === "handoff note", text: detail }));
  const builds = await buildAndLaunchState(lead);
  const [editors, launch, brand] = await Promise.all([editorEmailsOfBusiness(lead.id), offeredLaunch(lead, domain?.dnsHost ?? null, builds.launch), brandFilesFor(lead.id)]);
  const files = brand.map(({ name, url, createdAt }) => ({ name, url, addedAt: createdAt }));
  return { lead: { ...leadView(lead), editorEmails: editors }, domain, ...builds, launch, files, messages: thread.map(({ kind, ...message }) => ({ ...message, automatic: kind === "automatic" })), notes, activity: history.map(({ at, actor, action, detail }) => ({ at, actor, action, detail })) };
}

export const NoteBody = z.object({ text: z.string().trim().min(1).max(4000), handoff: z.boolean().default(false) });

export async function addNote(key: BotKey, id: string, body: z.infer<typeof NoteBody>) {
  const lead = await ownedLead(key, id);
  await record(actorOf(key), body.handoff ? "handoff note" : "note", { businessId: lead.id, detail: body.text });
  return { ok: true };
}

export const StageBody = z.object({
  to: z.enum(STAGES),
  /** Accepted from older callers and ignored: the launch records the address. */
  siteUrl: z.url({ protocol: /^https$/ }).optional(),
  note: z.string().trim().max(4000).optional(),
});

const STAGE_EFFECTS: Partial<Record<Stage, (lead: Business, body: z.infer<typeof StageBody>, reason: string) => Promise<void>>> = {
  opted_out: (lead, _body, reason) => optOut(lead, reason),
  live: (lead) => updateBusiness(lead.id, { stage: "live", launchedAt: lead.launchedAt ?? new Date() }),
};

async function applyStage(lead: Business, body: z.infer<typeof StageBody>, actor: string) {
  const effect = STAGE_EFFECTS[body.to];
  if (effect) return effect(lead, body, body.note ?? `marked by ${actor}`);
  await updateBusiness(lead.id, { stage: body.to });
}

export async function moveStage(key: BotKey, id: string, body: z.infer<typeof StageBody>) {
  const lead = await ownedLead(key, id);
  const bot = key.bot as Bot;
  // Client care was once told to mark a cancelled client lost. They keep their stage until a founder ends their service.
  if (bot === "client_care" && lead.stage === "live" && body.to === "lost") {
    return { ok: true, stage: lead.stage, note: "Nothing moved: a client stays live. The admin ends their service when the plan ends." };
  }
  if (!canMove(bot, lead.stage, body.to)) throw new BotError(403, `You can't move a lead from ${lead.stage} to ${body.to}. Flag it for a founder instead.`);
  if (body.to === "live" && !lead.siteUrl) throw new BotError(409, "This site hasn't launched, so it can't be marked live. Launch it, or flag it for a founder.");
  const actor = actorOf(key);
  if (body.note) await record(actor, "handoff note", { businessId: lead.id, detail: body.note });
  await applyStage(lead, body, actor);
  await record(actor, `moved to ${body.to}`, { businessId: lead.id, detail: body.to === "live" ? lead.siteUrl : "" });
  return { ok: true, stage: body.to };
}

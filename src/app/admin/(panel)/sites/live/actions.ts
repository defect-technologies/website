"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { record } from "@/server/activity";
import { requireFounder } from "@/server/auth/session";
import { editorReady, emailSignInLink, enterUrl, linksReady } from "@/server/editor/signInLinks";
import { businessById } from "@/server/leads/businesses";
import { SendOutcomeUnknown } from "@/server/mail/gmail";
import { resendWelcome } from "@/server/onboarding/welcome";
import { relaunchLiveSites, type Relaunch } from "@/server/runner/relaunch";
import { addClientSite, changeSiteOwner, clientSite } from "@/server/sites/clientSites";
import { addEditorAndRecord, isSiteEditor, normalizeEmail, removeEditorAndRecord } from "@/server/sites/siteEditors";

export type AddSiteValues = { slug: string; ownerEmail: string; url: string; businessId: string };
export type AddSiteResult = { problems: string[]; values: AddSiteValues };

const RESERVED_SLUGS = new Set(["new"]);

const ownerEmail = z.email("The owner's email doesn't look right.");

const NewSite = z.object({
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "The slug can use lowercase letters, numbers and single hyphens, like sunrise-florist.")
    .max(60, "The slug can be up to 60 characters.")
    .refine((slug) => !RESERVED_SLUGS.has(slug), "That slug is reserved. Pick another."),
  ownerEmail,
  url: z.url({ protocol: /^https$/, error: "The site's address has to start with https://." }),
  businessId: z.union([z.literal(""), z.uuid()]),
});

function submittedValues(form: FormData): AddSiteValues {
  const field = (name: keyof AddSiteValues) => String(form.get(name) ?? "");
  return { slug: field("slug"), ownerEmail: field("ownerEmail"), url: field("url"), businessId: field("businessId") };
}

export async function addSiteAction(_previous: AddSiteResult, form: FormData): Promise<AddSiteResult> {
  const founder = await requireFounder();
  const values = submittedValues(form);
  const parsed = NewSite.safeParse(values);
  if (!parsed.success) return { problems: parsed.error.issues.map((issue) => issue.message), values };
  const business = parsed.data.businessId ? await businessById(parsed.data.businessId) : null;

  const { slug, url } = parsed.data;
  const site = await addClientSite({ slug, ownerEmail: parsed.data.ownerEmail, url, businessId: business?.id ?? null, createdBy: founder.email });
  if (!site) return { problems: [`There's already a site called ${slug}. Pick another slug.`], values };

  await record(founder.email, "added a site", { businessId: site.businessId, detail: `${site.url}, owned by ${site.ownerEmail}` });
  revalidatePath("/admin", "layout");
  redirect(`/admin/sites/live/${encodeURIComponent(slug)}?added=1`);
}

export async function updateLiveSitesAction(): Promise<Relaunch> {
  const founder = await requireFounder();
  const result = await relaunchLiveSites(founder.email);
  await record(founder.email, "updated all live sites", { detail: `${result.queued.length} queued, ${result.skipped.length} left as they are` });
  revalidatePath("/admin", "layout");
  return result;
}

const sitePage = (slug: string, query: string) => `/admin/sites/live/${encodeURIComponent(slug)}?${query}`;

export async function sendLinkAction(form: FormData) {
  const founder = await requireFounder();
  const site = await clientSite(String(form.get("slug") ?? ""));
  if (!site) redirect("/admin/sites?status=live");
  if (!linksReady()) redirect(sitePage(site.slug, "link=not-ready"));
  try {
    await emailSignInLink(site);
  } catch (error) {
    console.error(`[editor] Sign-in email for ${site.slug} failed to send`, error);
    redirect(sitePage(site.slug, "link=failed"));
  }
  await record(founder.email, "emailed a sign-in link", { businessId: site.businessId, detail: `${site.url} to ${site.ownerEmail}` });
  redirect(sitePage(site.slug, "link=sent"));
}

/** The welcome email again, to whoever owns the site now. Only a client who has paid has one. */
export async function resendWelcomeAction(form: FormData) {
  const founder = await requireFounder();
  const site = await clientSite(String(form.get("slug") ?? ""));
  if (!site) redirect("/admin/sites?status=live");
  const business = site.businessId ? await businessById(site.businessId) : null;
  if (!business?.paidAt) redirect(sitePage(site.slug, "welcome=not-client"));
  try {
    await resendWelcome(business, site.ownerEmail, founder.email);
  } catch (error) {
    console.error(`[welcome] Welcome email for ${site.slug} failed to send`, error);
    redirect(sitePage(site.slug, error instanceof SendOutcomeUnknown ? "welcome=unconfirmed" : "welcome=failed"));
  }
  revalidatePath("/admin", "layout");
  redirect(sitePage(site.slug, "welcome=sent"));
}

/** Signs the founder into the client's editor as themselves, so their edits are logged under their own name. */
export async function openEditorAction(form: FormData) {
  const founder = await requireFounder();
  const site = await clientSite(String(form.get("slug") ?? ""));
  if (!site) redirect("/admin/sites?status=live");
  if (!editorReady()) redirect(sitePage(site.slug, "editor=not-ready"));
  await record(founder.email, "opened a site's editor", { businessId: site.businessId, detail: site.url });
  redirect(await enterUrl(site, founder.email));
}

export async function changeOwnerAction(form: FormData) {
  const founder = await requireFounder();
  const slug = String(form.get("slug") ?? "");
  const parsed = ownerEmail.safeParse(String(form.get("ownerEmail") ?? "").trim());
  if (!parsed.success) redirect(sitePage(slug, "owner=invalid"));
  const site = await changeSiteOwner(slug, parsed.data);
  if (!site) redirect("/admin/sites?status=live");
  await record(founder.email, "changed a site's owner", { businessId: site.businessId, detail: `${site.url} is now owned by ${site.ownerEmail}` });
  revalidatePath("/admin", "layout");
  redirect(sitePage(slug, "owner=changed"));
}

async function siteForEditors(form: FormData) {
  const founder = await requireFounder();
  const site = await clientSite(String(form.get("site") ?? ""));
  if (!site) redirect("/admin/sites?status=live");
  return { founder, site };
}

export async function addEditorAction(form: FormData) {
  const { founder, site } = await siteForEditors(form);
  const result = await addEditorAndRecord(site, String(form.get("email") ?? ""), founder.email);
  redirect(sitePage(site.slug, `editors=${result}`));
}

export async function removeEditorAction(form: FormData) {
  const { founder, site } = await siteForEditors(form);
  await removeEditorAndRecord(site, String(form.get("email") ?? ""), founder.email);
  redirect(sitePage(site.slug, "editors=removed"));
}

/** The same one-time editor link the owner gets, sent to one of the site's editors. */
export async function sendEditorLinkAction(form: FormData) {
  const { founder, site } = await siteForEditors(form);
  const email = normalizeEmail(String(form.get("email") ?? ""));
  if (!linksReady()) redirect(sitePage(site.slug, "link=not-ready"));
  if (!(await isSiteEditor(site.id, email))) redirect(sitePage(site.slug, "editors=not-editor"));
  try {
    await emailSignInLink(site, email);
  } catch (error) {
    console.error(`[editor] Sign-in email for an editor of ${site.slug} failed to send`, error);
    redirect(sitePage(site.slug, "link=failed"));
  }
  await record(founder.email, "emailed an editor a sign-in link", { businessId: site.businessId, detail: `${site.url} to ${email}` });
  redirect(sitePage(site.slug, `link=sent&to=${encodeURIComponent(email)}`));
}

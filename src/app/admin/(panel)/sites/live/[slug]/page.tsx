import { requireFounder } from "@/server/auth/session";
import { ArrowSquareOut, EnvelopeSimple, HandWaving, UserSwitch, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmForm } from "@/components/admin/ConfirmSubmit";
import OpenEditorButton from "@/components/admin/OpenEditorButton";
import PathBar from "@/components/admin/shell/PathBar";
import SiteEditors from "@/components/admin/SiteEditors";
import SubmitButton from "@/components/admin/SubmitButton";
import { TextField } from "@/components/admin/fields";
import { Card, KeyValue, Notice, SectionHeading, StatusMark, When } from "@/components/admin/ui";
import { businessPath, pipelinePath } from "@/lib/adminPaths";
import { LINK_MINUTES, editorReady, linksReady } from "@/server/editor/signInLinks";
import { businessById } from "@/server/leads/businesses";
import { launchedKit } from "@/server/runner/jobs";
import { clientSite, type ClientSiteRow } from "@/server/sites/clientSites";
import { editorsOf } from "@/server/sites/siteEditors";
import { addEditorAction, changeOwnerAction, removeEditorAction, resendWelcomeAction, sendEditorLinkAction, sendLinkAction } from "../actions";

type Query = { added?: string; link?: string; to?: string; owner?: string; editor?: string; editors?: string; welcome?: string };
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Query> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireFounder();
  const site = await clientSite((await params).slug);
  return { title: site ? new URL(site.url).host : "Site" };
}

function facts(site: ClientSiteRow, kit: string): [string, React.ReactNode][] {
  return [
    [
      "Address",
      <a key="url" href={site.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
        {new URL(site.url).host}
        <ArrowSquareOut size={14} aria-hidden="true" />
      </a>,
    ],
    ["Slug", <span key="slug" className="font-mono">{site.slug}</span>],
    ["Repo", <span key="repo" className="font-mono">site-{site.slug}</span>],
    ["Client", site.businessId ? <Link key="client" href={businessPath(site.businessId)} className="underline decoration-ink/30 underline-offset-4 hover:decoration-ink">{site.businessName}</Link> : "Not linked"],
    ["Kit", kit || "Unknown"],
    ["Added", <span key="added">{site.createdBy}, <When date={site.createdAt} /></span>],
  ];
}

const EDITOR_RESULTS: Record<string, ["good" | "bad", string]> = {
  added: ["good", "Editor added. They can sign in at defect.tech/portal, or you can email them a link."],
  "already-editor": ["good", "They can already edit this site."],
  "is-owner": ["bad", "That's the owner's email. Owners can already edit their site."],
  invalid: ["bad", "Check that editor's email address and try again."],
  removed: ["good", "Editor removed. Their sign-in links stop working."],
  "not-editor": ["bad", "That address isn't an editor of this site anymore."],
};

function editorNotices(result?: string): [boolean, "good" | "bad", string][] {
  const found = result ? EDITOR_RESULTS[result] : undefined;
  return found ? [[true, ...found]] : [];
}

function welcomeNotices(ownerEmail: string, result?: string): [boolean, "good" | "bad", string][] {
  return [
    [result === "sent", "good", `Sent ${ownerEmail} the welcome email.`],
    [result === "unconfirmed", "bad", "Gmail did not confirm. Check Sent in Gmail before sending the welcome email again."],
    [result === "failed", "bad", "The welcome email was not sent. Check the inbox in Settings > Connections, then try again."],
    [result === "not-client", "bad", "Only a client who has paid gets the welcome email."],
  ];
}

function notices(site: ClientSiteRow, query: Query) {
  const host = new URL(site.url).host;
  const shown: [boolean, "good" | "bad" | "warn", string][] = [
    [Boolean(query.added), "good", "Site added."],
    [query.link === "sent", "good", `Emailed ${query.to || site.ownerEmail} a link. It works once, within ${LINK_MINUTES} minutes.`],
    [query.link === "not-ready", "bad", "Sign-in links are off. Set SIGN_IN_EMAIL_API_KEY, SIGN_IN_EMAIL_FROM and EDITOR_MASTER_SECRET on this Vercel project."],
    [query.link === "failed", "bad", "Resend refused the link, so nothing was sent. Check Resend's logs, then try again."],
    [query.owner === "changed", "good", `Sign-in links for ${host} now go to ${site.ownerEmail}.`],
    [query.editor === "not-ready", "bad", "Set EDITOR_MASTER_SECRET on this Vercel project to open the editor."],
    [query.owner === "invalid", "bad", "Check that email address and try again."],
    ...editorNotices(query.editors),
    ...welcomeNotices(site.ownerEmail, query.welcome),
  ];
  return shown.filter(([visible]) => visible).map(([, tone, text]) => (
    <Notice key={text} tone={tone}>
      {text}
    </Notice>
  ));
}

export default async function SitePage({ params, searchParams }: Props) {
  await requireFounder();
  const site = await clientSite((await params).slug);
  if (!site) notFound();
  const query = await searchParams;
  const ready = linksReady();
  const editors = await editorsOf(site.id);
  const business = site.businessId ? await businessById(site.businessId) : null;
  const kit = await launchedKit(site.businessId);

  return (
    <>
      <PathBar always crumbs={[{ label: "Pipeline", href: pipelinePath() }, site.businessId ? { label: site.businessName ?? "Client", href: businessPath(site.businessId) } : { label: "Live", href: pipelinePath("live") }]} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="heading-page break-words">{new URL(site.url).host}</h1>
        <OpenEditorButton slug={site.slug} label="Open editor" variant="solid" disabled={!editorReady()} />
      </header>
      {notices(site, query)}
      <Card className="p-6">
        <KeyValue rows={facts(site, kit)} />
      </Card>

      <section className="flex flex-col gap-3">
        <SectionHeading>Owner</SectionHeading>
        {!ready && <StatusMark icon={WarningCircle} tone="warn" label="Sign-in links off" detail="Set SIGN_IN_EMAIL_API_KEY, SIGN_IN_EMAIL_FROM and EDITOR_MASTER_SECRET on this Vercel project." />}
        <div className="flex flex-wrap items-start gap-2">
          <form action={sendLinkAction}>
            <input type="hidden" name="slug" value={site.slug} />
            <SubmitButton variant="soft" disabled={!ready} icon={<EnvelopeSimple size={18} aria-hidden="true" />}>
              Email {site.ownerEmail} a sign-in link
            </SubmitButton>
          </form>
          {business?.paidAt && (
            <ConfirmForm
              action={resendWelcomeAction}
              fields={{ slug: site.slug }}
              trigger="Send the welcome email again"
              question={`Send the welcome email to ${site.ownerEmail}?`}
              confirmLabel="Send"
              triggerVariant="soft"
              icon={<HandWaving size={18} aria-hidden="true" />}
            />
          )}
        </div>
        <Card className="p-6">
          <form action={changeOwnerAction} className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="slug" value={site.slug} />
            <div className="min-w-64 flex-1">
              <TextField label="New owner's email" name="ownerEmail" type="email" required autoComplete="off" />
            </div>
            <SubmitButton variant="soft" icon={<UserSwitch size={18} aria-hidden="true" />}>
              Change owner
            </SubmitButton>
          </form>
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading count={editors.length}>Editors</SectionHeading>
        <SiteEditors
          slug={site.slug}
          editors={editors}
          addAction={addEditorAction}
          removeAction={removeEditorAction}
          sendLinkAction={sendEditorLinkAction}
          sendLinkDisabled={!ready}
          showHistory
          addHint="Editors sign in to the portal and edit this site. Billing and change requests stay with the owner."
        />
      </section>
    </>
  );
}

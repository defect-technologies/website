import "server-only";
import { withScheme } from "@/lib/webAddress";

function optional(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function required(name: string): string {
  const value = optional(name);
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

/** Fails where the address is used, never while modules load, so "next build" and tests need no SITE_URL. */
function siteUrl(): string {
  const configured = optional("SITE_URL");
  if (configured) return configured;
  if (process.env.NODE_ENV === "development") return "http://localhost:3217";
  const previewHost = optional("VERCEL_ENV") === "preview" ? optional("VERCEL_URL") : "";
  if (previewHost) return `https://${previewHost}`;
  throw new Error("SITE_URL is not set. See .env.example.");
}

export const isDevelopment = process.env.NODE_ENV === "development";

/** A shortcut past Google sign-in and Gmail, for running locally. Never on in a production build. */
export const devShortcutsEnabled = isDevelopment && optional("ADMIN_DEV_SIGN_IN") === "1";

export const env = {
  databaseUrl: () => optional("DATABASE_URL"),
  authSecret: () => required("AUTH_SECRET"),
  siteUrl,
  /** The host cold email links to, apart from defect.tech. Unset, they stay on SITE_URL. */
  outreachUrl: () => withScheme(optional("OUTREACH_URL")) || siteUrl(),
  founderEmails: () =>
    optional("ADMIN_EMAILS")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  /** On once the Google sign-in consent screen is published, so owners outside the test-user list can use it. */
  portalGoogle: () => optional("PORTAL_GOOGLE_SIGN_IN") === "1",
  signInClient: () => ({ id: optional("GOOGLE_SIGNIN_CLIENT_ID"), secret: optional("GOOGLE_SIGNIN_CLIENT_SECRET") }),
  mailClient: () => ({ id: optional("GOOGLE_MAIL_CLIENT_ID"), secret: optional("GOOGLE_MAIL_CLIENT_SECRET") }),
  /** The service account that reads free/busy for defect.tech/call. Each calendar is shared with it as "See only free/busy". */
  serviceAccountJson: () => optional("GOOGLE_SERVICE_ACCOUNT_JSON"),
  /** The calendars a call must not clash with. The first one is also invited to each call. */
  callCalendars: () =>
    optional("CALL_CALENDARS")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  /** With PREVIEW_EXPIRY=1 the daily job also deletes an unpaid business's preview once it is old. */
  previewExpiry: () => optional("PREVIEW_EXPIRY") === "1",
  engineToken: () => optional("ENGINE_TOKEN"),
  cronSecret: () => optional("CRON_SECRET"),
  stripeKey: () => optional("STRIPE_API_KEY"),
  /** Public by design: the welcome page loads Stripe's checkout form with it. */
  stripePublishableKey: () => optional("STRIPE_PUBLISHABLE_KEY"),
  /** Shown with the seller's name at checkout and in the Terms once set. */
  businessStreetAddress: () => optional("BUSINESS_STREET_ADDRESS"),
  vercel: () => ({
    token: optional("VERCEL_TOKEN"),
    teamId: optional("VERCEL_TEAM_ID"),
    previewProject: optional("VERCEL_PREVIEW_PROJECT"),
    /** The secret of the defect-previews deployment webhook, which points each lead's preview link at its newest deploy. */
    webhookSecret: optional("VERCEL_WEBHOOK_SECRET"),
  }),
  healthchecksKey: () => optional("HEALTHCHECKS_API_KEY"),
  /** The project's ping key, with which each cron reports how its run went. Unset, nothing is sent. */
  healthchecksPingKey: () => optional("HC_PING_KEY"),
  sitesDatabaseUrl: () => optional("SITES_DATABASE_URL"),
  /**
   * The defect-brand-files Blob store, connected to this project with the BRAND_FILES prefix. Never the client
   * sites' shared store (siteImagesToken): that one can write every live site's images (defect-tech 02-system/image-storage.md).
   */
  brandFilesToken: () => optional("BRAND_FILES_READ_WRITE_TOKEN"),
  signInEmail: () => ({ apiKey: optional("SIGN_IN_EMAIL_API_KEY"), from: optional("SIGN_IN_EMAIL_FROM") }),
  /** The one editor key older client sites share. With EDITOR_MASTER_SECRET unset, every site uses it. See sites/siteKeys.ts. */
  editorSecret: () => optional("EDITOR_SECRET"),
  /** Each client site's editor key is derived from this, and only defect.tech holds it. */
  editorMasterSecret: () => optional("EDITOR_MASTER_SECRET"),
  editorSharedKeySites: () =>
    optional("EDITOR_SHARED_KEY_SITES")
      .split(",")
      .map((slug) => slug.trim())
      .filter(Boolean),
  /** The client sites' shared image store, for handing their editors short-lived upload tokens. */
  siteImagesToken: () => optional("SITE_IMAGES_READ_WRITE_TOKEN"),
  /** Fine-grained, Contents read-only on defect-technologies/defect-tech. The bots' instructions are read from there. */
  githubReadToken: () => optional("GITHUB_READ_TOKEN"),
  /** Writes product descriptions and alt text from photos for owners in their site editor. */
  anthropicKey: () => optional("ANTHROPIC_API_KEY"),
};

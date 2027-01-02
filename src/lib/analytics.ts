import type { CaptureResult, PostHog, PostHogConfig } from "posthog-js";
import { CLICK_PAGES, EVENTS_PATH, isMeasuredPath, isRecordedPath, scrubProperties, withoutSecrets } from "./measuredVisit";

/** Every event we send by name. Page views, and clicks on the public pages, are recorded by PostHog itself. */
type Events = {
  website_requested: undefined;
  call_booked: undefined;
  checkout_opened: { monthly_price: number };
  checkout_failed: { monthly_price: number };
  payment_submitted: undefined;
  payment_failed: undefined;
  plan_started: { monthly_price: number };
};

/** PostHog's project token, from next.config.ts. Without it nothing loads and nothing is sent. */
const TOKEN = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ?? "";

let loading: Promise<PostHog> | null = null;

/** Whether the portal is showing for an owner who agreed to be recorded. Nobody has until the portal says so. */
let agreed = false;

function keepPrivate(event: CaptureResult | null): CaptureResult | null {
  if (!event || !isMeasuredPath(window.location.pathname)) return null;
  const path = event.properties.$pathname;
  if (typeof path === "string" && !isMeasuredPath(path)) return null;
  return {
    ...event,
    properties: scrubProperties(event.properties),
    ...(event.$set && { $set: scrubProperties(event.$set) }),
    ...(event.$set_once && { $set_once: scrubProperties(event.$set_once) }),
  };
}

/** Our own addresses can appear in any attribute of a recorded page, and in the address bar the recording shows. */
const RECORDING: PostHogConfig["session_recording"] = {
  // We watch owners fill in the portal's forms to find what goes wrong.
  maskAllInputs: false,
  maskInputOptions: { password: true },
  maskAttributeFn: (_name, value) => withoutSecrets(value),
  maskCapturedNetworkRequestFn: (request) => ({ ...request, name: withoutSecrets(request.name ?? "") }),
  captureJsonLd: false,
};

/**
 * No cookies and no named people, as the privacy policy says. A visit's random id is kept in the browser tab, and goes
 * when the tab closes. PostHog's cookieless mode would keep nothing at all, but it can't record. Recording starts only
 * from the portal, and also needs the "Record user sessions" switch in the PostHog project.
 */
const SETTINGS: Partial<PostHogConfig> = {
  api_host: EVENTS_PATH,
  ui_host: "https://us.posthog.com",
  defaults: "2026-08-30",
  persistence: "sessionStorage",
  person_profiles: "never",
  before_send: keepPrivate,
  autocapture: { url_allowlist: CLICK_PAGES },
  capture_pageview: "history_change",
  capture_pageleave: true,
  disable_session_recording: true,
  session_recording: RECORDING,
  enable_recording_console_log: false,
  capture_heatmaps: false,
  capture_dead_clicks: false,
  // An error is saved beside the recording of the visit it happened in. ErrorScreen logs what broke a page.
  capture_exceptions: { capture_unhandled_errors: true, capture_unhandled_rejections: true, capture_console_errors: true },
  capture_performance: false,
  disable_surveys: true,
  disable_external_dependency_loading: true,
  advanced_disable_feature_flags: true,
};

async function load(): Promise<PostHog> {
  const { default: posthog } = await import("posthog-js");
  posthog.init(TOKEN, SETTINGS);
  return posthog;
}

/** Called once as the page loads, before React. PostHog comes in its own file, so the page never waits for it. */
export function startAnalytics() {
  if (!TOKEN || loading || !isMeasuredPath(window.location.pathname)) return;
  loading = load();
  // An ad blocker or a lost connection can stop the file. The page works the same without it.
  loading.catch(() => {});
}

export function track<Name extends keyof Events>(name: Name, ...[properties]: Events[Name] extends undefined ? [] : [Events[Name]]) {
  loading?.then((posthog) => posthog.capture(name, properties)).catch(() => {});
}

async function startRecording() {
  if (!loading) return;
  // The recorder comes from our own files, so the page never runs a script from another site. No other page loads it.
  const [posthog] = await Promise.all([loading, import("posthog-js/dist/posthog-recorder")]);
  // They may have left the portal while it loaded.
  if (agreed) posthog.startSessionRecording();
}

function stopRecording() {
  agreed = false;
  loading?.then((posthog) => posthog.stopSessionRecording()).catch(() => {});
}

/** The portal says whether its owner agreed, and takes it back when they leave, sign out or change their mind. */
export function setRecordingAgreed(value: boolean) {
  if (!value) return stopRecording();
  agreed = true;
  startRecording().catch(() => {});
}

/** Recording stops before a page outside the portal opens without a page load, so no part of that page is recorded. */
export function followNavigation(url: string) {
  if (agreed && !isRecordedPath(new URL(url, window.location.href).pathname)) stopRecording();
}

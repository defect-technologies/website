import type { CaptureResult, PostHog, PostHogConfig } from "posthog-js";
import { CLICK_PAGES, EVENTS_PATH, isMeasuredPath, scrubProperties } from "./measuredVisit";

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

/**
 * Cookieless: nothing is stored in the browser and nobody is identified, as the privacy policy says. The PostHog
 * project must have cookieless tracking switched on, or it throws these events away.
 */
const SETTINGS: Partial<PostHogConfig> = {
  api_host: EVENTS_PATH,
  ui_host: "https://us.posthog.com",
  defaults: "2026-08-30",
  cookieless_mode: "always",
  person_profiles: "never",
  before_send: keepPrivate,
  autocapture: { url_allowlist: CLICK_PAGES },
  capture_pageview: "history_change",
  capture_pageleave: true,
  capture_heatmaps: false,
  capture_dead_clicks: false,
  capture_exceptions: false,
  capture_performance: false,
  disable_session_recording: true,
  disable_surveys: true,
  disable_external_dependency_loading: true,
  advanced_disable_flags: true,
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

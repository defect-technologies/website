import "server-only";
import { cache } from "react";
import { openFlags } from "./bots/flags";
import { expiredPreviewIds } from "./leads/previewExpiry";
import { threadSummaries } from "./mail/threads";
import { outreachQueue } from "./outreach/queue";
import { runnerSettings } from "./runner/settings";
import { outreachSettings } from "./settings";
import { openSpotChecks } from "./spotChecks";

/**
 * Readers that several parts of one page ask for: the layout's badges, the pipeline, the open business. React's cache
 * runs each once per request, so a page reads the queue or the flags one time however many parts use them.
 */
export const queueOnce = cache(outreachQueue);
export const flagsOnce = cache(openFlags);
export const threadsOnce = cache(threadSummaries);
export const spotChecksOnce = cache(openSpotChecks);
export const runnerSettingsOnce = cache(runnerSettings);
export const outreachSettingsOnce = cache(outreachSettings);
export const expiredPreviewsOnce = cache(() => expiredPreviewIds());

/** When this request began to read. A page gives it to the browser, which reads the page again when it shows an old copy. */
export const readStarted = cache(() => Date.now());

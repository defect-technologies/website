/** Where a preview build is. Active ones block a second build of the same lead. */
export const PREVIEW_JOB_STATUSES = ["queued", "claimed", "running", "done", "failed", "waiting_for_usage"] as const;
export type PreviewJobStatus = (typeof PREVIEW_JOB_STATUSES)[number];

export const ACTIVE_JOB_STATUSES = ["queued", "claimed", "running"] as const satisfies readonly PreviewJobStatus[];

export const FINISHED_JOB_STATUSES = ["done", "failed", "waiting_for_usage"] as const satisfies readonly PreviewJobStatus[];

/** How many sites the runner puts live at once, beside a build (RUNNER_LAUNCHES_AT_ONCE in defect-tech's engine/runner/lib.mjs). */
export const LAUNCHES_AT_ONCE = 2;

export const JOB_STATUS_LABEL: Record<PreviewJobStatus, string> = {
  queued: "Queued",
  claimed: "Starting",
  running: "Building",
  done: "Built",
  failed: "Failed",
  waiting_for_usage: "Waiting for Claude usage",
};

/**
 * A build the runner skipped before building: a look at the business's current site found it already good, so a
 * redesign wouldn't win them over. Stored as a failed job with this step (no migration needed), never retried,
 * not counted against the daily cap, and shown as its own lead status.
 */
export const SKIPPED_STEP = "Skipped: their site is already good";

/** A queued build of a business that opted out. Stored like a skip, and counted like one. */
export const CANCELLED_STEP = "Cancelled: they opted out";

/** The steps of a failed job that never ran a build, so it is neither a failure nor one of the day's builds. */
export const ERASED_STEP = "Cancelled: a founder is deleting them";

export const NOT_BUILT_STEPS: string[] = [SKIPPED_STEP, CANCELLED_STEP, ERASED_STEP];

export function isSkipped(job: { status: PreviewJobStatus; step?: string | null } | null | undefined): boolean {
  return job?.status === "failed" && job.step === SKIPPED_STEP;
}

/**
 * A build that stopped after it made the lead's design boards: a founder chooses one, and that choice queues the job
 * that builds the site. Stored as a done job with this step (no migration needed). It builds nothing, so it isn't
 * counted against the daily cap or as a success after failures.
 */
export const BOARDS_STEP = "Three designs for a founder to choose from";

export function isBoards(job: { status: PreviewJobStatus; step?: string | null } | null | undefined): boolean {
  return job?.status === "done" && job.step === BOARDS_STEP;
}

/** How a finished build ended, in the order the Builds page lists them. */
export const BUILD_OUTCOMES = ["built", "launched", "prepared", "boards", "failed", "skipped", "paused"] as const;
export type BuildOutcome = (typeof BUILD_OUTCOMES)[number];

export const BUILD_OUTCOME_LABEL: Record<BuildOutcome, string> = { built: "Built", launched: "Launched", prepared: "Ready to go live", boards: "Boards sent", failed: "Failed", skipped: "Skipped", paused: "Paused" };

const FINISHED_AS: Record<string, BuildOutcome> = { launch: "launched", prepare: "prepared" };

export function buildOutcome(job: { status: PreviewJobStatus; step?: string | null; kind?: string | null }): BuildOutcome {
  if (job.status === "failed" && NOT_BUILT_STEPS.includes(job.step ?? "")) return "skipped";
  if (isBoards(job)) return "boards";
  if (job.status === "failed") return "failed";
  if (job.status === "waiting_for_usage") return "paused";
  return FINISHED_AS[job.kind ?? "preview"] ?? "built";
}

/** What the Builds list hides until a founder shows it: sent boards are waiting on the Designs page, not on a build. */
export const HIDDEN_BY_DEFAULT: readonly BuildOutcome[] = ["boards"];

/** The outcomes a `?hide=failed,skipped` value names, the default with no value, none with an empty one. Anything else in it is ignored. */
export function hiddenOutcomes(value: string | undefined): BuildOutcome[] {
  if (value === undefined) return [...HIDDEN_BY_DEFAULT];
  const named = new Set((value ?? "").split(","));
  return BUILD_OUTCOMES.filter((outcome) => named.has(outcome));
}

/**
 * A preview build (or rebuild with a note), a launch onto the client's own Vercel project, or a prepare: a launch's
 * work, done before the owner approves it, so that their approval takes seconds (server/runner/goLive.ts).
 */
export const JOB_KINDS = ["preview", "launch", "prepare"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

/**
 * How old a preview deployment that no lead uses gets before the daily cleanup deletes it. engine/ops/cleanup_previews.py
 * reads this number from the admin with the previews to keep (server/leads/previewsToKeep.ts), which it never deletes.
 */
export const UNUSED_PREVIEW_DAYS = 30;

/** How many times a lead's build may fail in a row before it's left for a founder. */
export const MAX_FAILED_BUILDS = 2;

/** How many times one job may end without a verdict (cut off, a build computer fault, a claim that throws) before it fails. */
export const MAX_JOB_FAULTS = 3;

/** How many build computer faults in a row, or how many businesses whose builds fail in a row, stop all Claude work. */
export const FAILURES_BEFORE_STOP = 3;

export const FAULT_STEP = "Stopped: the build ended three times without a result";

export const LOG_TAIL_LIMIT = 8000;

/** The parts of a job's note, as one note with a blank line between them. */
export const joinNotes = (...notes: string[]) => notes.filter(Boolean).join("\n\n");

/** The engine strips this exact text to tell an automatic retry from a founder's note: change it there in the same release. */
export const RETRY_NOTE = "The last build of this site failed. Read verify/report.md and the latest design/review-*.md, and fix every failure they list before anything else.";

/** What a founder wrote in a job's note, without the automatic retry's own words. */
export function founderNote(note: string): string {
  return note.replace(RETRY_NOTE, "").trim();
}

/** The line in a note that asks the builder for a new design. The pipeline reads the same line (pipeline.py, note_lines). */
export const NEW_DESIGN_NOTE = "Start a new design.";

const NEW_DESIGN_LINE = NEW_DESIGN_NOTE.toLowerCase().replace(/\.+$/, "");

export function asksForNewDesign(note: string): boolean {
  return note.split("\n").some((line) => line.trim().toLowerCase().replace(/\.+$/, "") === NEW_DESIGN_LINE);
}

/** Whether a new design was asked for after the retry's words. What stands before them came from the failed build's own note. */
export function asksAnewForNewDesign(note: string): boolean {
  return asksForNewDesign(note.split(RETRY_NOTE).at(-1) ?? "");
}

/**
 * Whether a build with this note changes the preview the lead already has. That build keeps the preview's design, so it
 * makes no design boards: boards would stop it and replace the design the founder wrote about.
 */
export function changesBuiltPreview(note: string, previewUrl: string): boolean {
  const written = founderNote(note);
  return Boolean(written) && Boolean(previewUrl) && !asksForNewDesign(written);
}

/** The name the runner's own requests carry, such as the retry of a failed build. */
export const RUNNER_ACTOR = "bot:runner";

/** Whether a person asked for the build. The runner, its own picks and the other bots sign with a name, a person with their address. */
export const isAskedByPerson = (requestedBy: string): boolean => requestedBy.includes("@");

/** What "Build it anyway" sends without a founder's own words. A runner from before `asked` skips a build with no note. */
export const BUILD_ANYWAY_NOTE = "Build this site even if their current one is good.";

/** The lead's present preview as the runner built it: its address and the site-kit version it was built on. */
export type BuiltPreview = { previewUrl: string; kitVersion: string };

/**
 * Whether the runner repairs the built site with this job's note and does not build it again: a founder's note about
 * the preview the lead has, built on the kit the runner has now. The repair reads nothing again, plans nothing and asks
 * no outside reviewer, because the founder who wrote the note looks at the result. Another bot's request is built the
 * long way, with its outside review. So is a note on a site built on an older kit (or one whose kit nobody reported): a
 * repair keeps the site's kit, and only the current kit is supported, so the note becomes a full build on it.
 */
export function isRepair(job: { kind: string; note: string; requestedBy: string }, built: BuiltPreview, currentKit: string): boolean {
  const byAnotherBot = job.requestedBy.startsWith("bot:") && job.requestedBy !== RUNNER_ACTOR;
  const onCurrentKit = Boolean(currentKit) && built.kitVersion === currentKit;
  return job.kind === "preview" && !byAnotherBot && onCurrentKit && changesBuiltPreview(job.note, built.previewUrl);
}

/** Settings the founders control from Settings > Automation. */
export type RunnerSettings = {
  dailyCap: number;
  pausedUntil: string | null;
  outreachPicksPreviews: boolean;
  /** When the queue is empty, the runner's next poll queues the highest-scoring new lead with an email. */
  autoQueue: boolean;
  /** A first build stops after it made three design boards, and goes on when a founder has chosen one. */
  designBoards: boolean;
  /** Both founders get an email when designs wait for a choice or a built site waits for a look. */
  tellFounders: boolean;
  /** The runner stops drawing designs for new leads while this many wait for a founder's choice. */
  mostDesignsWaiting: number;
  /** Failures since the last build that worked. */
  failureStreak: FailureStreak;
  /** Set when repeated failures stopped all Claude work. A founder's Resume clears it. */
  stopped: { at: string; reason: string } | null;
};

export type FailureStreak = { machine: number; leads: string[] };

export const NO_FAILURES: FailureStreak = { machine: 0, leads: [] };

export const DEFAULT_RUNNER_SETTINGS: RunnerSettings = { dailyCap: 10, pausedUntil: null, outreachPicksPreviews: false, autoQueue: true, designBoards: true, tellFounders: true, mostDesignsWaiting: 20, failureStreak: NO_FAILURES, stopped: null };

/**
 * How soon an idle runner is told to ask for work again, when the admin's database does not bill by the minute awake.
 * A founder's choice or note then starts its build in about a minute.
 */
export const RUNNER_ASK_AGAIN_SECONDS = 60;

/** Env var the runner machine keeps its admin key in. */
export const RUNNER_KEY_ENV = "DEFECT_RUNNER_KEY";

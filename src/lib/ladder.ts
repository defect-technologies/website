import { BOARD_LETTERS, isRedrawn, revisedLetter } from "./boards";
import { changesBuiltPreview, isBoards, isCancelled, isSkipped, type PreviewJobStatus } from "./previewJobs";
import type { Stage } from "./stages";

/**
 * The nine steps a business moves through, from the search that found it to a live site. Every page of the admin
 * names a business by its step: the stage in the database, its latest build and its design boards each know only a
 * part of where it is.
 */
export const LADDER = ["found", "design", "build", "check", "send", "emailed", "talking", "setting_up", "live"] as const;
export type LadderStep = (typeof LADDER)[number];
/** Closed is off the ladder: a business we passed on, lost or may not email. */
export type Step = LadderStep | "closed";
export const STEPS: Step[] = [...LADDER, "closed"];

export const STEP_LABEL: Record<Step, string> = {
  found: "Found",
  design: "Design",
  build: "Build",
  check: "Check",
  send: "Send",
  emailed: "Emailed",
  talking: "Talking",
  setting_up: "Setting up",
  live: "Live",
  closed: "Closed",
};

const SLUG: Record<Step, string> = { found: "found", design: "design", build: "build", check: "check", send: "send", emailed: "emailed", talking: "talking", setting_up: "setting-up", live: "live", closed: "closed" };

export const stepSlug = (step: Step) => SLUG[step];

export function stepFromSlug(slug: string): Step | null {
  return STEPS.find((step) => SLUG[step] === slug) ?? null;
}

/** Who moves the business on from here: a founder, the runner or a bot, the owner, or nobody. */
export type Holder = "you" | "machine" | "them" | "nobody";

/** `warn`: nothing goes on until a person finds something out, though no work is stuck. */
type CauseSpec = { label: string; holder: Holder; stuck?: boolean; warn?: boolean };

/** Why a business is where it is. The businesses of a step are listed in groups by cause. */
export const CAUSE = {
  asks_you: { label: "A bot asks you", holder: "you" },
  yours_to_answer: { label: "Wait for your answer", holder: "you" },
  founder_handles: { label: "A founder answers them", holder: "nobody" },
  found_waiting: { label: "Wait for the runner", holder: "machine" },
  found_no_email: { label: "No way to email them", holder: "nobody", warn: true },
  found_no_website: { label: "No website", holder: "nobody" },
  found_idle: { label: "Not started again", holder: "nobody" },
  design_choose: { label: "Wait for your choice", holder: "you" },
  design_drawing: { label: "Drawing designs now", holder: "machine" },
  design_queued: { label: "Waiting for the runner to draw designs", holder: "machine" },
  build_failed: { label: "The build failed", holder: "you", stuck: true },
  build_skipped: { label: "The runner skipped your build", holder: "you", stuck: true },
  build_abandoned: { label: "The runner stopped partway", holder: "you", stuck: true },
  build_paused: { label: "Wait for Claude usage", holder: "machine" },
  building: { label: "Building now", holder: "machine" },
  build_queued: { label: "In the queue", holder: "machine" },
  check_repair: { label: "Back from a repair", holder: "you" },
  check_held: { label: "Held by the outside reviewer", holder: "you" },
  check_waiting: { label: "Wait for your check", holder: "you" },
  send_blocked: { label: "The email cannot go out", holder: "you", stuck: true },
  send_manual: { label: "Wait for you to send", holder: "you" },
  send_ready: { label: "Go out in work hours", holder: "machine" },
  emailed_follow_up_due: { label: "Follow-up waits for you to send", holder: "you" },
  emailed_opened: { label: "Opened the preview", holder: "them" },
  emailed_followed_up: { label: "Got the follow-up", holder: "them" },
  emailed_waiting: { label: "Wait for their reply", holder: "them" },
  talking_ours: { label: "Wait for our answer", holder: "machine" },
  talking_theirs: { label: "Wait for their answer", holder: "them" },
  setup_test: { label: "A test, ready to launch", holder: "you" },
  setup_launching: { label: "The site launches now", holder: "machine" },
  setup_working: { label: "The Onboarding bot sets them up", holder: "machine" },
  setup_cancelled: { label: "Cancelled their plan", holder: "nobody" },
  live_cancelled: { label: "Cancelled their plan", holder: "nobody" },
  live_request: { label: "A request is open", holder: "machine" },
  live_test: { label: "A test site, live", holder: "nobody" },
  live_ok: { label: "No open request", holder: "nobody" },
  closed_passed: { label: "Skipped by the runner", holder: "nobody" },
  closed_by_you: { label: "Passed by a founder", holder: "nobody" },
  closed_cancelled: { label: "Cancelled", holder: "nobody" },
  closed_lost: { label: "Lost", holder: "nobody" },
  closed_opted_out: { label: "Opted out", holder: "nobody" },
} as const satisfies Record<string, CauseSpec>;

export type Cause = keyof typeof CAUSE;

export const causeSpec = (cause: Cause): CauseSpec => CAUSE[cause];

/** The groups of each step, in the order the step page lists them: what the runner works on now, then what needs a founder. */
export const STEP_CAUSES: Record<Step, Cause[]> = {
  found: ["asks_you", "found_no_email", "found_no_website", "found_idle", "found_waiting"],
  design: ["design_drawing", "asks_you", "build_abandoned", "design_choose", "design_queued"],
  build: ["building", "asks_you", "build_failed", "build_skipped", "build_abandoned", "build_paused", "build_queued"],
  check: ["asks_you", "check_repair", "check_held", "check_waiting"],
  send: ["asks_you", "send_blocked", "send_manual", "send_ready"],
  emailed: ["asks_you", "emailed_follow_up_due", "emailed_opened", "emailed_followed_up", "emailed_waiting"],
  talking: ["asks_you", "yours_to_answer", "talking_ours", "talking_theirs", "founder_handles"],
  setting_up: ["asks_you", "setup_cancelled", "yours_to_answer", "setup_test", "setup_launching", "setup_working", "founder_handles"],
  live: ["asks_you", "yours_to_answer", "live_cancelled", "live_request", "live_test", "live_ok", "founder_handles"],
  closed: ["closed_passed", "closed_by_you", "closed_cancelled", "closed_lost", "closed_opted_out"],
};

export type Place = { step: Step; cause: Cause };

export type LatestJob = { status: PreviewJobStatus; step: string; kind: string; note: string; abandoned: boolean; /** A founder asked for this build, or for the one it retries. */ askedByFounder: boolean };

/**
 * A lead's newest design boards: they wait for a choice, a founder turned them down and new ones are due, or one was
 * chosen and the choice still waits for its build or is being built now.
 */
export type BoardState = "waiting" | "redraw" | "chosen" | null;

/**
 * A lead's boards as the ladder reads them: whether one still waits, and what the last decision about them was. A build
 * stamps the choice it takes, so a choice stamped by the lead's present job is the one that job builds. Reading it as
 * used up put Sunshine Pool Covers in Design while its site was being built (30 December).
 */
export function boardStateOf(waiting: boolean, decided: { chosenLetter: string | null; builtJobId: string | null } | null, jobId: string | null = null): BoardState {
  if (waiting) return "waiting";
  if (!decided) return null;
  if (isRedrawn(decided.chosenLetter) || revisedLetter(decided.chosenLetter)) return "redraw";
  const chosen = (BOARD_LETTERS as readonly string[]).includes(decided.chosenLetter ?? "");
  const open = !decided.builtJobId || decided.builtJobId === jobId;
  return chosen && open ? "chosen" : null;
}

/** Everything the place of one business depends on, read by src/server/pipeline.ts. */
export type LadderFacts = {
  stage: Stage;
  hasWebsite: boolean;
  /** We have an address to write to. Without one, nothing is designed or built (server/leads/reachable.ts). */
  reachable: boolean;
  previewUrl: string;
  /** A build was asked for at some time, so the runner doesn't start this business by itself again. */
  previewRequested: boolean;
  firstSent: boolean;
  followedUp: boolean;
  /** The follow-up is due and only a founder can send it. */
  followUpDue: boolean;
  opened: boolean;
  paid: boolean;
  cancelled: boolean;
  job: LatestJob | null;
  board: BoardState;
  /** A founder's or designer's verdict on the preview the business has now. */
  review: "approved" | "changes" | null;
  /** The runner built the present preview, so it can be reviewed and repaired. */
  builtByRunner: boolean;
  /** The present preview came back from a repair of a founder's notes. */
  repaired: boolean;
  /** How many checks stop the first email. */
  sendBlockers: number;
  lastMessage: "in" | "out" | null;
  /** A bot asked a founder to decide or fix something about this business. */
  flagged: boolean;
  /** An email from this client waits for an answer. */
  requestOpen: boolean;
  /** A founder answers this business themselves, so the bots send it nothing. */
  founderAnswers: boolean;
  /** They wrote last and no bot is going to answer in time. */
  unanswered: boolean;
  /** Set for a test business only: it goes from its check straight to its launch. */
  test?: { launched: boolean };
};

export type LadderSettings = { designBoards: boolean; autoSend: boolean };

const at = (step: Step, cause: Cause): Place => ({ step, cause });

const isActiveJob = (job: LatestJob | null): job is LatestJob => Boolean(job) && ["queued", "claimed", "running"].includes(job!.status);

/** A build in the queue or in work. */
const buildInWork = (facts: LadderFacts): LatestJob | null => (isActiveJob(facts.job) ? facts.job : null);

/** Whether the job stops at three designs: the runner decides the same way when it claims the job (server/runner/api.ts). */
function drawsDesigns(job: LatestJob, facts: LadderFacts, settings: LadderSettings): boolean {
  if (facts.board === "redraw") return true;
  if (!settings.designBoards || facts.board === "chosen") return false;
  return !changesBuiltPreview(job.note, facts.previewUrl);
}

function jobPlace(job: LatestJob, facts: LadderFacts, settings: LadderSettings): Place {
  const draws = job.kind === "preview" && drawsDesigns(job, facts, settings);
  const step = draws ? "design" : "build";
  if (job.status === "queued") return at(step, draws ? "design_queued" : "build_queued");
  if (job.abandoned) return at(step, "build_abandoned");
  return at(step, draws ? "design_drawing" : "building");
}

const failedBuild = (facts: LadderFacts) => facts.job?.status === "failed" && facts.job.kind === "preview" && !isSkipped(facts.job);

/** A build a founder asked for that the runner turned down: it stays with the founder, where a skip of the runner's own pick closes. */
const skippedAskedBuild = ({ job }: LadderFacts) => isSkipped(job) && Boolean(job?.askedByFounder);

/** Why a build stopped without a site, when a founder has to act on it. */
function stoppedBuild(facts: LadderFacts): Place | null {
  if (skippedAskedBuild(facts)) return at("build", "build_skipped");
  return failedBuild(facts) ? at("build", "build_failed") : null;
}

/** Work that was asked for and that no runner takes, because we can't write to the business. A build that already runs goes on, and one a founder asked for that failed says so first. */
function waitsForAddress(facts: LadderFacts): boolean {
  if (facts.reachable || ["claimed", "running"].includes(facts.job?.status ?? "")) return false;
  if (stoppedBuild(facts)) return !facts.job?.askedByFounder;
  return facts.board === "redraw" || isActiveJob(facts.job);
}

/** A design or a build in progress, which says more about where the business is than its stage does. */
function workPlace(facts: LadderFacts, settings: LadderSettings): Place | null {
  if (facts.board === "waiting") return at("design", "design_choose");
  if (waitsForAddress(facts)) return facts.stage === "new" ? at("found", "found_no_email") : sendPlace(facts, settings);
  const job = buildInWork(facts);
  if (job) return jobPlace(job, facts, settings);
  // New designs that were asked for and failed for good are not on their way any more.
  if (facts.board === "redraw" && !stoppedBuild(facts)) return at("design", "design_queued");
  if (facts.job?.status === "waiting_for_usage") return at("build", "build_paused");
  return stoppedBuild(facts);
}

function foundPlace(facts: LadderFacts): Place {
  if (!facts.reachable) return at("found", "found_no_email");
  if (!facts.hasWebsite) return at("found", "found_no_website");
  return at("found", facts.previewRequested ? "found_idle" : "found_waiting");
}

function checkPlace(facts: LadderFacts, held: boolean): Place {
  if (facts.repaired) return at("check", "check_repair");
  return at("check", held ? "check_held" : "check_waiting");
}

function sendPlace(facts: LadderFacts, settings: LadderSettings): Place {
  if (facts.sendBlockers > 0) return at("send", "send_blocked");
  const goesByItself = settings.autoSend && facts.review === "approved";
  return at("send", goesByItself ? "send_ready" : "send_manual");
}

/** Stage new: not built, in work, or built and held back for a founder's look. */
function newPlace(facts: LadderFacts, settings: LadderSettings): Place {
  const notBuilt = isSkipped(facts.job) || isCancelled(facts.job);
  if (notBuilt && !facts.job?.askedByFounder) return at("closed", "closed_passed");
  const work = workPlace(facts, settings);
  if (work) return work;
  const built = facts.job?.status === "done" && !isBoards(facts.job) && Boolean(facts.previewUrl);
  return built ? checkPlace(facts, true) : foundPlace(facts);
}

/** Stage preview_built: the site is built and no first email went out. A preview nobody can review goes straight to Send. */
function builtPlace(facts: LadderFacts, settings: LadderSettings): Place {
  const work = workPlace(facts, settings);
  if (work) return work;
  const checked = facts.review === "approved" || !facts.builtByRunner;
  return checked ? sendPlace(facts, settings) : checkPlace(facts, false);
}

function emailedPlace(facts: LadderFacts): Place {
  if (facts.followUpDue) return at("emailed", "emailed_follow_up_due");
  if (facts.opened) return at("emailed", "emailed_opened");
  return at("emailed", facts.followedUp ? "emailed_followed_up" : "emailed_waiting");
}

/** A business a founder answers themselves waits for that founder when the owner wrote last. */
const founderPlace = (step: Step, facts: LadderFacts): Place => at(step, facts.lastMessage === "in" ? "yours_to_answer" : "founder_handles");

function talkingPlace(facts: LadderFacts): Place {
  if (facts.founderAnswers) return founderPlace("talking", facts);
  if (facts.unanswered) return at("talking", "yours_to_answer");
  return at("talking", facts.lastMessage === "in" ? "talking_ours" : "talking_theirs");
}

/** A launch the runner has or will take. One that is still queued when the client cancels waits until they come back. */
const siteLaunches = ({ job, cancelled }: LadderFacts) => isActiveJob(job) && job.kind === "launch" && !(cancelled && job.status === "queued");

function setupPlace(facts: LadderFacts): Place {
  if (siteLaunches(facts)) return at("setting_up", "setup_launching");
  if (facts.unanswered) return at("setting_up", "yours_to_answer");
  if (facts.cancelled) return at("setting_up", "setup_cancelled");
  return facts.founderAnswers ? founderPlace("setting_up", facts) : at("setting_up", "setup_working");
}

function livePlace(facts: LadderFacts): Place {
  if (facts.unanswered) return at("live", "yours_to_answer");
  if (facts.cancelled) return at("live", "live_cancelled");
  if (facts.founderAnswers) return founderPlace("live", facts);
  return at("live", facts.requestOpen ? "live_request" : "live_ok");
}

function lostPlace(facts: LadderFacts): Place {
  if (facts.paid) return at("closed", "closed_cancelled");
  return at("closed", facts.firstSent ? "closed_lost" : "closed_by_you");
}

/**
 * An owner who is looking waits for the build that stopped, unless they wrote last: then their email comes first, but
 * never before a build a founder asked for. With no preview to look at, a build in work is where the business is.
 */
const unlessBuildFirst = (place: (facts: LadderFacts) => Place) => (facts: LadderFacts, settings: LadderSettings) => {
  const job = facts.previewUrl ? null : buildInWork(facts);
  if (job && facts.reachable) return jobPlace(job, facts, settings);
  const stopped = facts.lastMessage !== "in" || facts.job?.askedByFounder ? stoppedBuild(facts) : null;
  return stopped ?? place(facts);
};

const BY_STAGE: Record<Stage, (facts: LadderFacts, settings: LadderSettings) => Place> = {
  new: newPlace,
  preview_built: builtPlace,
  sent: unlessBuildFirst(emailedPlace),
  clicked: unlessBuildFirst(emailedPlace),
  replied: unlessBuildFirst(talkingPlace),
  paid: setupPlace,
  live: livePlace,
  lost: lostPlace,
  opted_out: () => at("closed", "closed_opted_out"),
};

/** A test is never emailed and never pays, so once its site is checked it waits for a founder to launch it. */
function testPlace(launched: boolean, facts: LadderFacts, settings: LadderSettings): Place {
  if (siteLaunches(facts)) return at("setting_up", "setup_launching");
  if (launched && facts.stage !== "lost" && !workPlace(facts, settings)) return at("live", "live_test");
  const place = BY_STAGE[facts.stage](facts, settings);
  return place.step === "send" ? at("setting_up", "setup_test") : place;
}

/** Where a business is, and why. A bot's open question about it comes before every other cause of its step. */
export function placeOf(facts: LadderFacts, settings: LadderSettings): Place {
  const place = facts.test ? testPlace(facts.test.launched, facts, settings) : BY_STAGE[facts.stage](facts, settings);
  return facts.flagged && place.step !== "closed" ? at(place.step, "asks_you") : place;
}

/** The number of a step on the ladder, 1 to 9, or null for Closed. */
export function stepNumber(step: Step): number | null {
  const index = (LADDER as readonly Step[]).indexOf(step);
  return index < 0 ? null : index + 1;
}

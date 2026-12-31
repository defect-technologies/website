import assert from "node:assert/strict";
import { test } from "node:test";
import { boardStateOf, LADDER, placeOf, STEP_CAUSES, stepFromSlug, stepNumber, stepSlug, STEPS, type LadderFacts } from "./ladder";
import { BOARDS_STEP, RETRY_NOTE, SKIPPED_STEP } from "./previewJobs";

const SETTINGS = { designBoards: true, autoSend: true };

const lead = (facts: Partial<LadderFacts> = {}): LadderFacts => ({
  stage: "new",
  hasWebsite: true,
  reachable: true,
  previewUrl: "",
  previewRequested: false,
  firstSent: false,
  followedUp: false,
  followUpDue: false,
  opened: false,
  paid: false,
  cancelled: false,
  job: null,
  board: null,
  review: null,
  builtByRunner: false,
  repaired: false,
  sendBlockers: 0,
  lastMessage: null,
  flagged: false,
  requestOpen: false,
  founderAnswers: false,
  unanswered: false,
  ...facts,
});

const job = (status: NonNullable<LadderFacts["job"]>["status"], fields: Partial<NonNullable<LadderFacts["job"]>> = {}) => ({ status, step: "", kind: "preview", note: "", abandoned: false, askedByFounder: false, ...fields });

const built = (facts: Partial<LadderFacts> = {}) => lead({ stage: "preview_built", previewUrl: "https://a.vercel.app", builtByRunner: true, job: job("done", { step: "Deployed" }), ...facts });

const causeOf = (facts: LadderFacts, settings = SETTINGS) => placeOf(facts, settings).cause;

test("a found business waits for the runner unless it can't be emailed or was started before", () => {
  assert.deepEqual(placeOf(lead(), SETTINGS), { step: "found", cause: "found_waiting" });
  assert.equal(causeOf(lead({ reachable: false })), "found_no_email");
  assert.equal(causeOf(lead({ hasWebsite: false })), "found_no_website");
  assert.equal(causeOf(lead({ previewRequested: true, job: job("done", { step: BOARDS_STEP }) })), "found_idle");
});

test("work asked for a business that we can't write to waits in Found, or in Send once its site is built", () => {
  const unreachable = { reachable: false };
  assert.equal(causeOf(lead({ ...unreachable, job: job("queued") })), "found_no_email");
  assert.equal(causeOf(lead({ ...unreachable, job: job("queued"), board: "chosen" })), "found_no_email");
  assert.equal(causeOf(lead({ ...unreachable, job: job("done", { step: BOARDS_STEP }), board: "redraw" })), "found_no_email");
  assert.equal(causeOf(lead({ ...unreachable, job: job("failed", { step: "Failed" }) })), "found_no_email");
  assert.equal(causeOf(lead({ ...unreachable, job: job("running"), board: "chosen" })), "building");
  assert.equal(causeOf(built({ ...unreachable, sendBlockers: 1, job: job("queued", { note: "Make the heading smaller." }) })), "send_blocked");
});

test("designs that wait for a choice come before any build of the same business", () => {
  assert.deepEqual(placeOf(lead({ board: "waiting", job: job("done", { step: BOARDS_STEP }) }), SETTINGS), { step: "design", cause: "design_choose" });
  assert.equal(causeOf(lead({ board: "waiting", job: job("queued") })), "design_choose");
  assert.equal(causeOf(built({ board: "waiting" })), "design_choose");
});

test("a first build draws designs when boards are on, and builds the site when a design is chosen or boards are off", () => {
  assert.equal(causeOf(lead({ job: job("queued") })), "design_queued");
  assert.equal(causeOf(lead({ job: job("running") })), "design_drawing");
  assert.equal(causeOf(lead({ job: job("queued"), board: "chosen" })), "build_queued");
  assert.equal(causeOf(lead({ job: job("running"), board: "chosen" })), "building");
  assert.equal(causeOf(lead({ job: job("queued") }), { designBoards: false, autoSend: true }), "build_queued");
  assert.equal(causeOf(lead({ board: "redraw", job: job("done", { step: BOARDS_STEP }) })), "design_queued");
});

test("a note about a built preview is built in Build, and a new build of it draws new designs", () => {
  assert.equal(causeOf(built({ job: job("queued", { note: "Make the heading smaller." }) })), "build_queued");
  assert.equal(causeOf(built({ job: job("queued") })), "design_queued");
});

test("designs the runner left partway are stuck in Design, not shown as being drawn", () => {
  const place = placeOf(lead({ job: job("running", { abandoned: true }) }), SETTINGS);
  assert.deepEqual(place, { step: "design", cause: "build_abandoned" });
  assert.ok(STEP_CAUSES.design.includes(place.cause));
});

test("a failed, left or paused build is in Build, and a skipped one is closed", () => {
  assert.equal(causeOf(lead({ job: job("failed", { step: "Failed", note: RETRY_NOTE }) })), "build_failed");
  assert.equal(causeOf(lead({ job: job("running", { abandoned: true }), board: "chosen" })), "build_abandoned");
  assert.equal(causeOf(lead({ job: job("waiting_for_usage") })), "build_paused");
  assert.deepEqual(placeOf(lead({ job: job("failed", { step: SKIPPED_STEP }) }), SETTINGS), { step: "closed", cause: "closed_passed" });
  const asked = job("failed", { step: SKIPPED_STEP, askedByFounder: true });
  assert.deepEqual(placeOf(lead({ job: asked }), SETTINGS), { step: "build", cause: "build_skipped" });
  assert.equal(causeOf(lead({ stage: "opted_out", job: asked })), "closed_opted_out");
});

test("an owner who is looking at a preview waits for the build that failed, unless they wrote last", () => {
  const failed = job("failed", { step: "Failed" });
  for (const stage of ["sent", "clicked", "replied"] as const) assert.equal(causeOf(lead({ stage, job: failed })), "build_failed");
  assert.equal(causeOf(lead({ stage: "replied", job: failed, lastMessage: "in" })), "talking_ours");
});

test("new designs that failed for good show as failed, not as queued", () => {
  assert.deepEqual(placeOf(lead({ board: "redraw", job: job("failed", { step: "Failed", askedByFounder: true }) }), SETTINGS), { step: "build", cause: "build_failed" });
});

test("a built site waits in Check until someone approves it", () => {
  assert.equal(causeOf(built()), "check_waiting");
  assert.equal(causeOf(built({ repaired: true })), "check_repair");
  assert.equal(causeOf(lead({ previewUrl: "https://a.vercel.app", builtByRunner: true, job: job("done", { step: "Deployed" }) })), "check_held");
});

test("an approved site is in Send, and says what stops its first email", () => {
  const approved = (facts: Partial<LadderFacts> = {}) => built({ review: "approved", ...facts });
  assert.equal(causeOf(approved()), "send_ready");
  assert.equal(causeOf(approved({ sendBlockers: 1 })), "send_blocked");
  assert.equal(causeOf(approved(), { designBoards: true, autoSend: false }), "send_manual");
  // A preview the runner didn't build can't be reviewed, so it waits for a founder to send it.
  assert.equal(causeOf(built({ builtByRunner: false })), "send_manual");
});

test("after the first email the stage places the business", () => {
  assert.equal(causeOf(lead({ stage: "sent", firstSent: true })), "emailed_waiting");
  assert.equal(causeOf(lead({ stage: "sent", firstSent: true, followedUp: true })), "emailed_followed_up");
  assert.equal(causeOf(lead({ stage: "clicked", firstSent: true, opened: true, followedUp: true })), "emailed_opened");
  assert.equal(causeOf(lead({ stage: "replied", lastMessage: "in" })), "talking_ours");
  assert.equal(causeOf(lead({ stage: "replied", lastMessage: "out" })), "talking_theirs");
  assert.equal(causeOf(lead({ stage: "paid", paid: true })), "setup_working");
  assert.equal(causeOf(lead({ stage: "paid", paid: true, job: job("running", { kind: "launch" }) })), "setup_launching");
  assert.equal(causeOf(lead({ stage: "live", paid: true })), "live_ok");
  assert.equal(causeOf(lead({ stage: "live", paid: true, requestOpen: true })), "live_request");
  assert.equal(causeOf(lead({ stage: "live", paid: true, cancelled: true })), "live_cancelled");
});

test("a business a founder answers waits for that founder when the owner wrote last", () => {
  assert.equal(causeOf(lead({ stage: "replied", founderAnswers: true, lastMessage: "in" })), "yours_to_answer");
  assert.equal(causeOf(lead({ stage: "replied", founderAnswers: true, lastMessage: "out" })), "founder_handles");
  assert.deepEqual(placeOf(lead({ stage: "paid", paid: true, founderAnswers: true }), SETTINGS), { step: "setting_up", cause: "founder_handles" });
  assert.equal(causeOf(lead({ stage: "paid", paid: true, founderAnswers: true, job: job("running", { kind: "launch" }) })), "setup_launching");
  assert.equal(causeOf(lead({ stage: "live", paid: true, founderAnswers: true, lastMessage: "in" })), "yours_to_answer");
});

test("a closed business says how it closed", () => {
  assert.equal(causeOf(lead({ stage: "lost" })), "closed_by_you");
  assert.equal(causeOf(lead({ stage: "lost", firstSent: true })), "closed_lost");
  assert.equal(causeOf(lead({ stage: "lost", firstSent: true, paid: true })), "closed_cancelled");
  assert.deepEqual(placeOf(lead({ stage: "paid", paid: true, cancelled: true }), SETTINGS), { step: "setting_up", cause: "setup_cancelled" });
  assert.equal(causeOf(lead({ stage: "paid", paid: true, cancelled: true, job: job("queued", { kind: "launch" }) })), "setup_cancelled");
  assert.equal(causeOf(lead({ stage: "opted_out", firstSent: true })), "closed_opted_out");
});

test("a bot's question comes before every other cause, except on a closed business", () => {
  assert.deepEqual(placeOf(lead({ stage: "paid", paid: true, flagged: true }), SETTINGS), { step: "setting_up", cause: "asks_you" });
  assert.equal(causeOf(lead({ stage: "lost", flagged: true })), "closed_by_you");
});

test("every cause a business can have is listed under its step", () => {
  const stages = ["new", "preview_built", "sent", "clicked", "replied", "paid", "live", "lost", "opted_out"] as const;
  for (const stage of stages) {
    for (const flagged of [false, true]) {
      const place = placeOf(lead({ stage, flagged }), SETTINGS);
      assert.ok(STEP_CAUSES[place.step].includes(place.cause), `${place.cause} is not listed under ${place.step}`);
    }
  }
});

test("boards read as waiting, due again, chosen and not built, or nothing", () => {
  assert.equal(boardStateOf(true, { chosenLetter: "a", builtJobId: null }), "waiting");
  assert.equal(boardStateOf(false, { chosenLetter: "redrawn:b", builtJobId: null }), "redraw");
  assert.equal(boardStateOf(false, { chosenLetter: "revise:c", builtJobId: null }), "redraw");
  assert.equal(boardStateOf(false, { chosenLetter: "replaced", builtJobId: null }), "redraw");
  assert.equal(boardStateOf(false, { chosenLetter: "b", builtJobId: null }), "chosen");
  assert.equal(boardStateOf(false, { chosenLetter: "b", builtJobId: "job-1" }), null);
  assert.equal(boardStateOf(false, { chosenLetter: "b", builtJobId: "job-1" }, "job-1"), "chosen");
  assert.equal(boardStateOf(false, { chosenLetter: "b", builtJobId: "job-1" }, "job-2"), null);
  assert.equal(boardStateOf(false, { chosenLetter: "cleared", builtJobId: null }), null);
  assert.equal(boardStateOf(false, null), null);
});

test("a step has an address and a number, and Closed has no number", () => {
  for (const step of STEPS) assert.equal(stepFromSlug(stepSlug(step)), step);
  assert.equal(stepFromSlug("nowhere"), null);
  assert.deepEqual(LADDER.map(stepNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(stepNumber("closed"), null);
});

test("a reply no bot will answer waits for a founder at every stage that talks", () => {
  for (const stage of ["replied", "paid", "live"] as const) {
    assert.equal(causeOf(lead({ stage, lastMessage: "in", unanswered: true })), "yours_to_answer");
  }
  assert.equal(causeOf(lead({ stage: "replied", lastMessage: "in" })), "talking_ours");
  assert.equal(causeOf(lead({ stage: "live", paid: true, cancelled: true, lastMessage: "in", unanswered: true })), "yours_to_answer");
});

test("a due follow-up that only a founder can send waits for the founder", () => {
  const sent = lead({ stage: "sent", firstSent: true, opened: true, followUpDue: true });
  assert.deepEqual(placeOf(sent, SETTINGS), { step: "emailed", cause: "emailed_follow_up_due" });
});

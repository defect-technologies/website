import type { Step } from "./ladder";

/** The six steps an owner's site takes, as a founder tells it. Pipeline's nine steps stay the one source of where a business is. */
export const PATH_STEPS = ["start", "design", "build", "check", "paid", "live"] as const;
export type PathStep = (typeof PATH_STEPS)[number];

/** `missed`: the business is past this step and nothing shows that it was ever done. */
export type PathState = "done" | "here" | "missed" | "ahead";

/** The path step a business is on while it stands on a step of the ladder. A built site that was checked waits to be paid for. */
const ON: Record<Step, PathStep | null> = { found: "start", design: "design", build: "build", check: "check", send: "paid", emailed: "paid", talking: "paid", setting_up: "live", live: "live", closed: null };

/** What the data says was done, whatever step the business is on now. */
export type PathDone = Record<PathStep, boolean>;

export function pathOf(step: Step, done: PathDone): { step: PathStep; state: PathState }[] {
  const here = step === "live" && done.live ? null : ON[step];
  const reached = Math.max(here ? PATH_STEPS.indexOf(here) : -1, ...PATH_STEPS.map((name, index) => (done[name] ? index : -1)));
  return PATH_STEPS.map((name, index) => {
    if (name === here) return { step: name, state: "here" };
    if (done[name]) return { step: name, state: "done" };
    return { step: name, state: index < reached ? "missed" : "ahead" };
  });
}

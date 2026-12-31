import { LADDER, stepNumber, type Step } from "@/lib/ladder";

/** The first bar is this high in pixels, and each one after it is higher by the second number: the stairs of Pipeline's own icon. */
const FIRST = 5;
const RISE = 2;

const BAR = { passed: "w-1 bg-ink/45", here: "w-2.5 bg-ink", ahead: "w-1 border border-ink/35" };

function barOf(number: number, here: number | null) {
  if (here === null || number > here) return BAR.ahead;
  return number === here ? BAR.here : BAR.passed;
}

/** Where a business is on the nine steps, as stairs: solid up to its own step, which is wider, and hollow after it. Closed is all hollow. */
export default function StepMark({ step }: { step: Step }) {
  const here = stepNumber(step);
  return (
    <span className="flex shrink-0 items-end gap-0.5" aria-hidden="true">
      {LADDER.map((name, index) => (
        <span key={name} className={`rounded-[1px] ${barOf(index + 1, here)}`} style={{ height: FIRST + index * RISE }} />
      ))}
    </span>
  );
}

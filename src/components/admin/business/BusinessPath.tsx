import type { Icon } from "@phosphor-icons/react";
import { CheckCircle, Circle, MinusCircle, RadioButton } from "@phosphor-icons/react/dist/ssr";
import { pathOf, type PathState, type PathStep } from "@/lib/businessPath";
import type { Step } from "@/lib/ladder";
import type { pathFacts } from "@/server/businessPath";

type Look = { icon: Icon; weight: "fill" | "regular"; mark: string; label: string; said: string };

const LOOK: Record<PathState, Look> = {
  done: { icon: CheckCircle, weight: "fill", mark: "text-ink", label: "text-ink", said: "done" },
  here: { icon: RadioButton, weight: "fill", mark: "text-vermilion", label: "text-ink font-semibold", said: "now" },
  missed: { icon: MinusCircle, weight: "regular", mark: "text-ink-faint", label: "text-ink-faint", said: "not on record" },
  ahead: { icon: Circle, weight: "regular", mark: "text-ink/35", label: "text-ink-faint", said: "not yet" },
};

const LABEL: Record<Exclude<PathStep, "start">, string> = { design: "Design", build: "Build", check: "Check", paid: "Paid", live: "Live" };

type Props = { step: Step; facts: Awaited<ReturnType<typeof pathFacts>>; /** Who the step waits for, as the end of "Build ...". */ waits: string };

/** The whole way of a business from the first word to a live site, with the step it is on and who that step waits for. */
export default function BusinessPath({ step, facts, waits }: Props) {
  const nameOf = (name: PathStep) => (name === "start" ? facts.start : LABEL[name]);
  const steps = pathOf(step, facts.done);
  const here = steps.find(({ state }) => state === "here");
  return (
    <section aria-label="Path" className="flex flex-col gap-2">
      <ol className="flex">
        {steps.map(({ step: name, state }, index) => {
          const { icon: Mark, weight, mark, label, said } = LOOK[state];
          const last = index === steps.length - 1;
          return (
            <li key={name} aria-current={state === "here" ? "step" : undefined} className={`flex flex-col gap-1 ${last ? "" : "flex-1"}`}>
              <span className="flex items-center gap-1 pr-1" aria-hidden="true">
                <Mark size={22} weight={weight} className={`shrink-0 ${mark}`} />
                {!last && <span className={`h-0.5 flex-1 rounded-full ${state === "done" ? "bg-ink" : "bg-ink/15"}`} />}
              </span>
              <span className={`pr-1 text-xs sm:text-sm ${label}`}>
                {nameOf(name)}
                <span className="sr-only">, {said}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {here && waits && (
        <p className="text-ink-soft text-sm">
          <span className="text-ink font-semibold">{nameOf(here.step)}</span> {waits}
        </p>
      )}
    </section>
  );
}

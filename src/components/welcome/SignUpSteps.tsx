import type { Step } from "@/content/welcome";
import KnifeStroke from "../admin/KnifeStroke";

function StepBody({ step }: { step: Step }) {
  return (
    <>
      {step.detail && <p className="text-ink-soft max-w-[46ch] text-lg text-pretty wrap-break-word">{step.detail}</p>}
      {step.finish && <p className="font-display text-vermilion text-7xl leading-none font-black lg:text-[5rem] xl:text-[5.5rem]">{step.finish}</p>}
    </>
  );
}

/** What happens after checkout, in order. Once they've paid, the knife stroke marks the step they're on. */
export default function SignUpSteps({ steps, current }: { steps: Step[]; current?: number }) {
  return (
    <ol className={`grid gap-x-16 gap-y-10 ${steps.length > 2 ? "lg:grid-cols-3 lg:gap-x-10" : "md:grid-cols-2"}`}>
      {steps.map((step, index) => {
        const here = index === current;
        return (
          <li key={step.title} aria-current={here ? "step" : undefined} className="flex gap-6">
            <span className="font-display relative isolate h-fit w-8 shrink-0 text-center text-7xl leading-none font-black tabular-nums">
              {here && <KnifeStroke variant={index} className="text-vermilion/35 absolute -inset-x-3 inset-y-2 -z-10 h-[calc(100%-1rem)] w-[calc(100%+1.5rem)]" />}
              {index + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h3 className="heading-card text-ink">{step.title}</h3>
              <StepBody step={step} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

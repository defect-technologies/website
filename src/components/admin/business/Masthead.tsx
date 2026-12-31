import { CaretRight, Flask } from "@phosphor-icons/react/dist/ssr";
import { pipelinePath, TESTS_PATH } from "@/lib/adminPaths";
import { STEP_LABEL, stepNumber, type Step } from "@/lib/ladder";
import { payOf } from "@/lib/pay";
import { isTest } from "@/lib/testBusiness";
import type { PipelineRow } from "@/server/pipeline";
import type { Business } from "@/server/db/schema";
import AdminLink, { LinkArrow } from "../shell/AdminLink";
import StepMark from "./StepMark";

function StepLink({ step, business }: { step: Step; business: Business }) {
  const number = stepNumber(step);
  return (
    <AdminLink href={isTest(business) ? TESTS_PATH : pipelinePath(step, { b: business.id })} className="text-ink hover:bg-paper-shade focus-visible:outline-ink -mx-2 inline-flex min-h-11 w-fit items-center gap-3 rounded-control px-2 font-medium focus-visible:outline-2">
      <StepMark step={step} />
      <span className="whitespace-nowrap">{STEP_LABEL[step]}</span>
      <span className="sr-only">{`${number ? `, step ${number} of 9` : ""}. Show it in ${isTest(business) ? "Tests" : "Pipeline"}`}</span>
      <LinkArrow className="text-ink-faint">
        <CaretRight size={14} weight="bold" aria-hidden="true" />
      </LinkArrow>
    </AdminLink>
  );
}

/** What they pay, in the face of the name it stands across from: ink when money comes in, pale when none does. */
function Pays({ business }: { business: Business }) {
  const { pays, amount, per, note } = payOf(business);
  return (
    <p className="flex shrink-0 flex-col items-end gap-1 text-right">
      <span className="flex items-baseline gap-1.5">
        <span className={`heading-page tabular-nums ${pays ? "" : "text-ink/35"}`}>{amount}</span>
        <span className={pays ? "font-medium" : "text-ink-soft"}>{per}</span>
      </span>
      <span className="text-ink-soft text-sm">{note}</span>
    </p>
  );
}

/** Stands where a real business shows its price, so nobody takes a test for one. */
function TestMark() {
  return (
    <p className="bg-paper-shade flex shrink-0 items-center gap-2 rounded-control px-3 py-1.5 text-sm font-medium max-lg:col-span-2 max-lg:w-fit">
      <Flask size={16} aria-hidden="true" />
      No payment, no emails
    </p>
  );
}

/** Who this is, where they are on the ladder, and what they pay us. */
export default function Masthead({ row: { business, place } }: { row: PipelineRow }) {
  return (
    <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3 lg:gap-x-6">
      <div className="flex flex-col gap-2 max-lg:contents">
        <h1 className="heading-page text-balance wrap-break-word max-lg:col-span-2">{business.businessName}</h1>
        <div className="max-lg:self-start">
          <StepLink step={place.step} business={business} />
        </div>
      </div>
      {isTest(business) ? <TestMark /> : <Pays business={business} />}
    </header>
  );
}

import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { businessPath } from "@/lib/adminPaths";
import { STEP_LABEL, stepNumber } from "@/lib/ladder";
import { followedBusiness } from "@/server/moved";
import { pipelineRow } from "@/server/pipeline";
import { standingNow } from "@/server/pipelineHealth";
import { buttonClasses } from "../../Button";
import { headlineOf } from "../FlagCard";
import StepMark from "../business/StepMark";
import { contextFor } from "../pipeline/BusinessParts";
import { stepCard } from "../pipeline/NextStep";
import AdminLink from "./AdminLink";
import MovedCard from "./MovedCard";

/** Where the business a founder just acted on is now and what happens to it next, read from the business itself. */
export default async function MovedNotice() {
  const followed = await followedBusiness();
  const row = followed && (await pipelineRow(followed.id));
  if (!followed || !row) return null;
  const [context, standing] = await Promise.all([contextFor(row), standingNow(row)]);
  const { say, sub } = stepCard({ ...context, botIsOff: standing.botIsOff });
  const { step } = row.place;
  const number = stepNumber(step);
  return (
    <MovedCard id={followed.id} mark={followed.mark}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
          <p className="text-lg leading-snug font-semibold text-balance">{row.business.businessName}</p>
          <p className="flex items-center gap-2 text-sm font-medium">
            <StepMark step={step} />
            {number ? `Pipeline, step ${number} of 9: ${STEP_LABEL[step]}` : `Pipeline: ${STEP_LABEL.closed}`}
          </p>
          <div className="text-ink-soft text-pretty">
            <p className="text-ink">{standing.asked[0] ? headlineOf(standing.asked[0].flag) : say}</p>
            {standing.asked.length === 0 && sub}
          </div>
        </div>
        <AdminLink href={businessPath(row.business.id)} className={buttonClasses("solid")}>
          Open the business
          <ArrowRight size={18} aria-hidden="true" />
        </AdminLink>
      </div>
    </MovedCard>
  );
}

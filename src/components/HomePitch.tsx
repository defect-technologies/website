import { DEFECT, priceRange } from "@/content/pricing";
import RequestWebsiteLink from "./RequestWebsiteLink";

const LINE = "max-w-[34ch] text-pretty";

/** What we do, what it costs and that you see it first, under the wordmark. It returns after the lines have begun to leave. */
export default function HomePitch({ shown }: { shown: boolean }) {
  return (
    <div className={`flex flex-col items-center gap-3 px-4 text-center transition-opacity duration-300 ${shown ? "delay-500" : "opacity-0"}`} inert={!shown}>
      <p className={`${LINE} text-ink text-xl`}>We make websites for small businesses. Updates and hosting cost {priceRange(DEFECT.monthly)} a month.</p>
      <p className={`${LINE} text-ink-soft text-base`}>You see your new website before you pay. You can cancel anytime.</p>
      <div className="pointer-events-auto mt-2">
        <RequestWebsiteLink />
      </div>
    </div>
  );
}

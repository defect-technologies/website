import { DEFECT, priceRange } from "@/content/pricing";
import RequestWebsiteLink from "./RequestWebsiteLink";

/** What we do and what it costs, under the wordmark. It returns after the lines have begun to leave. */
export default function HomePitch({ shown }: { shown: boolean }) {
  return (
    <div className={`flex flex-col items-center gap-3 px-4 text-center transition-opacity duration-300 ${shown ? "delay-500" : "opacity-0"}`} inert={!shown}>
      <p className="text-ink max-w-[34ch] text-xl text-pretty">We make websites for small businesses. Updates and hosting cost {priceRange(DEFECT.monthly)} a month.</p>
      <div className="pointer-events-auto mt-2">
        <RequestWebsiteLink />
      </div>
    </div>
  );
}

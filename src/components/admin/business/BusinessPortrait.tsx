import { pathFacts } from "@/server/businessPath";
import { boardById } from "@/server/boards/store";
import type { PipelineRow } from "@/server/pipeline";
import { holdingWorker, standingNow, workers } from "@/server/pipelineHealth";
import { phoneOf } from "@/server/prospects";
import { contextFor, Details, Emails, Events, Losses, SpotChecks, Switches, Warnings, Write } from "../pipeline/BusinessParts";
import { Card } from "../ui";
import BusinessPath from "./BusinessPath";
import { LastContact, Reach } from "./Contact";
import Masthead from "./Masthead";
import SitePicture, { hasPicture } from "./SitePicture";
import Statement, { MootQuestions, waitsFor } from "./Statement";

/** The site gets the wide side of the card. With none to show, the words do. */
const COLUMNS = { picture: "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]", bare: "lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" };

/** On a laptop two columns; on a phone their parts are one column, with the ways to reach the owner right after their words. */
const COLUMN = "max-lg:contents lg:flex lg:min-w-0 lg:flex-col lg:gap-8";

async function readPortrait(row: PipelineRow) {
  const { step } = row.place;
  const [context, all, board, phone, path] = await Promise.all([contextFor(row), workers(), row.boardId ? boardById(row.boardId) : null, phoneOf(row.business.id), pathFacts(row.business)]);
  return { context, worker: step === "closed" ? null : holdingWorker(step, all), designs: board?.options ?? [], phone, path };
}

/**
 * A business on a page of its own: its name, its step and what it pays; its site beside how things stand and whose move
 * it is; then what was said, how to reach them, and everything else there is to do.
 */
export default async function BusinessPortrait({ row }: { row: PipelineRow }) {
  const { business } = row;
  const { context: read, worker, designs, phone, path } = await readPortrait(row);
  const pictured = hasPicture(business, designs);
  const context = { ...read, pictured };
  const { detail } = context;
  const standing = await standingNow(row);

  return (
    <>
      <Masthead row={row} />
      <BusinessPath step={row.place.step} facts={path} waits={waitsFor(standing, row, worker)} />
      <Warnings business={business} detail={detail} />
      <Card as="section" aria-label="How things stand" className={`grid overflow-hidden ${pictured ? COLUMNS.picture : COLUMNS.bare}`}>
        <SitePicture business={business} designs={designs} />
        <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-7">
          <Statement standing={standing} context={context} worker={worker} />
        </div>
      </Card>
      <div className="mt-4 flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
        <div className={COLUMN}>
          <div className="flex flex-col gap-2">
            <LastContact business={business} thread={detail.thread} />
            <Emails business={business} detail={detail} />
          </div>
          <div className="order-2 flex flex-col gap-8">
            <Write row={row} detail={detail} />
            <Events detail={detail} />
          </div>
        </div>
        <div className={COLUMN}>
          <div className="order-1">
            <Reach business={business} phone={phone} />
          </div>
          <div className="order-3 flex flex-col gap-5">
            <Switches business={business} />
            <Losses business={business} />
            <div className="flex flex-col">
              <MootQuestions rows={standing.moot} />
              <SpotChecks detail={detail} />
              <Details business={business} detail={detail} picture={false} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

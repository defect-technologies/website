import type { ReactNode } from "react";
import { LADDER, STEP_LABEL, stepSlug, type LadderStep } from "@/lib/ladder";
import { MOST_SEARCHES_PER_NIGHT, nextSearches, SEARCH_AGAIN_AFTER_DAYS } from "@/lib/research";
import { devShortcutsEnabled } from "@/server/env";
import { boardsToChoose } from "@/server/boards/store";
import { claimNames } from "@/server/designers/claims";
import { funnelByArm } from "@/server/leads/businesses";
import { runnerDay } from "@/server/overview";
import { businessesWithWaitingDesigns } from "@/server/pipeline";
import { workers, type Worker } from "@/server/pipelineHealth";
import { outreachSettingsOnce } from "@/server/requestCache";
import { researchSettings } from "@/server/research";
import { kindTallies } from "@/server/review/criticProposals";
import { criticSettings } from "@/server/review/criticSettings";
import { runnerStatus } from "@/server/runner/status";
import { spotCheckSettings } from "@/server/spotChecks";
import WaitingActions from "../designs/WaitingActions";
import Fold from "../Fold";
import LeadTools from "../overview/LeadTools";
import RunnerHold from "../RunnerHold";
import CriticSettings from "../setup/CriticSettings";
import Ratings from "./Ratings";
import { SettingNumber, SettingSwitch, SettingText } from "./SettingControls";

const STATE_TONE = { quiet: "text-ink-soft", warn: "text-warn", bad: "text-bad" };

/**
 * One step's worker with everything that controls it. The block a step's worker line links to is marked when the page
 * opens on it, so a founder who came from Pipeline sees where they landed.
 */
function Block({ step, worker, children }: { step: LadderStep; worker: Worker; children?: ReactNode }) {
  return (
    <section id={stepSlug(step)} aria-labelledby={`${stepSlug(step)}-name`} className="bg-surface shadow-card target:ring-ink/40 scroll-mt-6 rounded-2xl p-5 target:ring-2">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-1">
        <h2 id={`${stepSlug(step)}-name`} className="flex items-baseline gap-2 text-lg font-semibold">
          {STEP_LABEL[step]}
          <span className="text-ink-faint text-base font-normal">{worker.name}</span>
        </h2>
        <p className={`text-sm ${STATE_TONE[worker.tone]}`}>{worker.state}</p>
      </header>
      {children && <div className="divide-ink/8 divide-y">{children}</div>}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4">
      <span className="text-base">{label}</span>
      <span className="text-ink-soft text-sm">{children}</span>
    </div>
  );
}

/** How many waiting designs Clear all takes: the ones no designer has claimed. */
async function clearableDesigns(): Promise<number> {
  const ids = (await boardsToChoose()).map((board) => board.businessId);
  return ids.length - (await claimNames(ids)).size;
}

/** The machine's settings, one block for each step of Pipeline. Each value is changed where it shows and saves by itself. */
export default async function Automation() {
  const [all, research, day, critics, tallies, checks, outreach, waiting, arms, clearable, { now }] = await Promise.all([workers(), researchSettings(), runnerDay(), criticSettings(), kindTallies(), spotCheckSettings(), outreachSettingsOnce(), businessesWithWaitingDesigns(), funnelByArm(), clearableDesigns(), runnerStatus()]);
  const runner = day.settings;
  const tonight = research.enabled ? nextSearches(research) : [];
  const allResting = research.enabled && research.niches.length > 0 && research.areas.length > 0 && tonight.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <Block step="found" worker={all.found}>
        <SettingSwitch name="search.enabled" label="Search each night" checked={research.enabled} />
        <SettingNumber name="search.searchesPerNight" label="Searches each night" value={research.searchesPerNight} min={1} max={MOST_SEARCHES_PER_NIGHT} />
        <SettingText name="search.niches" label={`Niches, ${research.niches.length} in the list, one on each line`} value={research.niches.join("\n")} rows={4} placeholder={"auto repair\ntattoo studio"} />
        <SettingText name="search.areas" label={`Areas, ${research.areas.length} in the list, one on each line`} value={research.areas.join("\n")} rows={3} placeholder={"Pasadena, CA\nGlendale, CA"} />
        {allResting && <p className="text-warn flex min-h-12 items-center text-sm text-pretty">Every niche and area was searched in the last {SEARCH_AGAIN_AFTER_DAYS} days. Add one to search tonight.</p>}
        {tonight.length > 0 && (
          <Fold title={`The next ${tonight.length} searches`}>
            <ul className="text-ink-soft flex flex-col gap-1 text-sm">
              {tonight.map((search) => (
                <li key={`${search.niche}|${search.area}`}>
                  {search.niche} in {search.area}
                </li>
              ))}
            </ul>
          </Fold>
        )}
        <Fold title="Add businesses from a file, and the price test">
          <LeadTools arms={arms} samples={devShortcutsEnabled} />
        </Fold>
      </Block>

      <Block step="design" worker={all.design}>
        <SettingSwitch name="runner.designBoards" label="Draw three designs before a build" checked={runner.designBoards} />
        <SettingNumber name="runner.mostDesignsWaiting" label="Businesses whose designs can wait" value={runner.mostDesignsWaiting} min={1} max={100} />
        {waiting > 1 && (
          <Fold title={`All ${waiting} waiting designs`}>
            <WaitingActions count={waiting} clearable={clearable} />
          </Fold>
        )}
      </Block>

      <Block step="build" worker={all.build}>
        <RunnerHold stopped={day.stopped} pausedUntil={day.pausedUntil} now={now} />
        <SettingSwitch name="runner.autoQueue" label="Start new businesses without me" checked={runner.autoQueue} />
        <SettingNumber name="runner.dailyCap" label="Builds each day" value={runner.dailyCap} min={0} max={100} />
        <SettingSwitch name="critics.enabled" label="Critics on each build" checked={critics.enabled} />
        <Fold title="What the critics may change without me">
          <CriticSettings settings={critics} tallies={tallies} />
        </Fold>
      </Block>

      <Block step="check" worker={all.check}>
        <SettingNumber name="checks.percent" label="Share of built sites that I rate" value={Math.round(checks.share * 1000) / 10} min={0} max={100} step={0.5} unit="%" />
        <SettingSwitch name="runner.tellFounders" label="Email me when a design or a site waits" checked={runner.tellFounders} />
        <Fold title="The ratings so far">
          <Ratings />
        </Fold>
      </Block>

      <Block step="send" worker={all.send}>
        <SettingSwitch name="send.autoSend" label="Send without me, after a site is approved" checked={outreach.autoSend} />
        <SettingNumber name="send.dailyLimit" label="Emails each day" value={outreach.dailyLimit} min={1} max={50} />
        <Fact label="Hours">Monday to Friday, 9 to 4 in Los Angeles</Fact>
      </Block>

      <Block step="emailed" worker={all.emailed}>
        <SettingNumber name="send.followUpAfterDays" label="Days before the follow-up" value={outreach.followUpAfterDays} min={1} max={30} />
      </Block>

      <Block step="talking" worker={all.talking}>
        <SettingSwitch name="runner.outreachPicksPreviews" label="The bot can ask for previews" checked={runner.outreachPicksPreviews} />
        <SettingText name="send.callLink" label="Booking page for calls. The bots send owners defect.tech/call, which opens this page when our calendars cannot take the call." value={outreach.callLink} placeholder="https://calendar.app.google/..." inputMode="url" />
      </Block>

      {LADDER.filter((step) => step === "setting_up" || step === "live").map((step) => (
        <Block key={step} step={step} worker={all[step]} />
      ))}
    </div>
  );
}

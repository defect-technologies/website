import { ArrowsClockwise, CheckCircle, Clock, Prohibit, Warning } from "@phosphor-icons/react/dist/ssr";
import { revokeBotKeyAction } from "@/app/admin/(panel)/setup/bots/actions";
import { isLate } from "@/lib/botWatch";
import { BOT_JOB, BOT_LABEL, BOTS, type Bot } from "@/lib/bots";
import { instructionsStatus, type InstructionsStatus } from "@/server/bots/instructions";
import { listBotKeys } from "@/server/bots/keys";
import type { BotKey } from "@/server/db/schema";
import { healthChecks } from "@/server/integrations/healthchecks";
import { connectedMailboxes } from "@/server/mail/outbox";
import CreateBotKeyForm from "../CreateBotKeyForm";
import Fold from "../Fold";
import HealthChecks from "../setup/HealthChecks";
import Inboxes, { MAILBOX_NOTICE } from "../setup/Inboxes";
import { ConfirmForm } from "../ConfirmSubmit";
import { Notice, StatusMark, When } from "../ui";
import { Card } from "../ui";

const SPEC_BOTS = BOTS.filter((bot) => bot !== "runner");

const lastSeen = (key: BotKey) => key.lastHeartbeatAt ?? key.lastUsedAt;

/** Whether the bot has fetched the instructions now on main. It fetches them at the start of every run. */
function InstructionsLine({ status }: { status: InstructionsStatus | undefined }) {
  if (!status || status.kind === "unconfigured") return null;
  if (status.kind === "unavailable") return <StatusMark icon={Warning} tone="warn" label="Instructions unavailable" detail={status.reason} />;
  if (status.kind === "current") return <StatusMark icon={CheckCircle} tone="good" label="Latest instructions" detail={status.latest} />;
  if (status.kind === "never") return <StatusMark icon={Clock} label="No instructions yet" detail={`It gets ${status.latest} on its next run.`} />;
  return <StatusMark icon={ArrowsClockwise} label="Runs old instructions" detail={`It is still on ${status.loaded}. The answer to its next check-in tells it to load ${status.latest}.`} />;
}

function KeyRow({ botKey }: { botKey: BotKey }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="min-w-32 font-medium">{botKey.name}</span>
      <span className="text-ink-faint text-sm" title={botKey.lastRoutine ? `Last routine: ${botKey.lastRoutine}` : undefined}>
        Checked in <When date={lastSeen(botKey)} />
      </span>
      <div className="ms-auto has-[[role=group]]:basis-full">
        <ConfirmForm
          action={revokeBotKeyAction}
          fields={{ id: botKey.id }}
          trigger="Revoke"
          question={botKey.bot === "runner" ? `Revoke ${botKey.name}? Builds stop until Boris puts a new key on the runner machine.` : `Revoke ${botKey.name}? It stops working at once.`}
          confirmLabel="Revoke it"
          variant="danger"
          triggerVariant="ghost"
          size="sm"
          icon={<Prohibit size={16} aria-hidden="true" />}
        />
      </div>
    </li>
  );
}

/** A bot's line: its name, and when it last checked in. A bot that is late or has no key says so in a warning colour. */
function BotTitle({ bot, keys, now, behind }: { bot: Bot; keys: BotKey[]; now: Date; behind: boolean }) {
  const seen = keys.map(lastSeen).filter((at): at is Date => Boolean(at)).sort((a, b) => b.getTime() - a.getTime())[0];
  const late = seen ? isLate(bot, seen, now) : false;
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-ink truncate font-medium">{BOT_LABEL[bot]}</span>
      <span className={`truncate text-sm font-normal ${late || keys.length === 0 ? "text-warn" : "text-ink-faint"}`}>
        {keys.length === 0 ? "No key, so it does no work" : seen ? <>{late ? "Late: its last check-in was " : "Checked in "}<When date={seen} /></> : "Never checked in"}
      </span>
      {behind && <span className="text-warn truncate text-sm font-normal">Runs old instructions</span>}
    </span>
  );
}

/**
 * What the admin is connected to: the Gmail inboxes it reads and sends from, the bots with their keys, and the health
 * of the scheduled jobs. A bot opens in place to show its keys and to make a new one.
 */
export default async function Connections({ mailbox }: { mailbox?: string }) {
  const [inboxes, allKeys, statuses, checks] = await Promise.all([connectedMailboxes(), listBotKeys(), Promise.all(SPEC_BOTS.map(instructionsStatus)), healthChecks()]);
  const instructions = new Map<Bot, InstructionsStatus>(SPEC_BOTS.map((bot, index) => [bot, statuses[index]]));
  const keys = allKeys.filter((botKey) => !botKey.revokedAt);
  const notice = mailbox ? MAILBOX_NOTICE[mailbox] : undefined;
  const now = new Date();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      <Inboxes inboxes={inboxes} />
      <Card as="section" aria-labelledby="bots" className="flex flex-col p-5">
        <h2 id="bots" className="heading-section pb-1">
          Bots
        </h2>
        {statuses.some((status) => status.kind === "unconfigured") && <Notice tone="warn">Set GITHUB_READ_TOKEN in Vercel (read-only Contents on defect-technologies/defect-tech) so that the bots can get their instructions.</Notice>}
        <div className="divide-ink/8 divide-y">
          {BOTS.map((bot) => {
            const own = keys.filter((botKey) => botKey.bot === bot);
            return (
              <Fold key={bot} title={<BotTitle bot={bot} keys={own} now={now} behind={instructions.get(bot)?.kind === "behind"} />}>
                <p className="text-ink-soft max-w-prose text-sm text-pretty">{BOT_JOB[bot]}</p>
                <InstructionsLine status={instructions.get(bot)} />
                {own.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {own.map((botKey) => (
                      <KeyRow key={botKey.id} botKey={botKey} />
                    ))}
                  </ul>
                )}
                <CreateBotKeyForm bot={bot} />
              </Fold>
            );
          })}
        </div>
      </Card>
      <HealthChecks result={checks} />
    </div>
  );
}

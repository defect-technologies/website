import { HourglassMedium, Play, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { resumeRunnerAction } from "@/app/admin/(panel)/setup/bots/actions";
import type { RunnerSettings } from "@/lib/previewJobs";
import { clockTime } from "./BuildProgress";
import SubmitButton from "./SubmitButton";
import { StatusMark } from "./ui";

type Props = { stopped: RunnerSettings["stopped"]; pausedUntil: Date | null; now: number };

function holdOf({ stopped, pausedUntil, now }: Props) {
  if (stopped) return { icon: WarningCircle, tone: "bad" as const, label: "Builds stopped", detail: stopped.reason };
  if (pausedUntil) return { icon: HourglassMedium, tone: "warn" as const, label: `Paused until ${clockTime(pausedUntil, now)}`, detail: "Claude's usage limit was hit." };
  return null;
}

/** Why the runner starts no builds, with the button that starts them again. Nothing when it isn't held. */
export default function RunnerHold(props: Props) {
  const hold = holdOf(props);
  if (!hold) return null;
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <StatusMark {...hold} />
      <form action={resumeRunnerAction}>
        <SubmitButton size="sm" variant="soft" icon={<Play size={16} aria-hidden="true" />}>
          Resume
        </SubmitButton>
      </form>
    </div>
  );
}

import type { Icon } from "@phosphor-icons/react";
import { Envelope, HandPointing, Minus, Robot, User, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { Holder } from "@/lib/ladder";

export type Mover = Holder | "stuck" | "inbox";

/** Each has its own shape and fill, so the marks read apart without their colours: solid for a founder's move, an outline for the owner's. */
const MARK: Record<Mover, { icon: Icon; className: string }> = {
  you: { icon: HandPointing, className: "bg-ink text-paper" },
  stuck: { icon: WarningCircle, className: "bg-bad text-paper" },
  machine: { icon: Robot, className: "bg-paper-shade text-ink" },
  them: { icon: User, className: "text-ink ring-2 ring-inset ring-ink" },
  nobody: { icon: Minus, className: "text-ink-faint border border-dashed border-ink/40" },
  inbox: { icon: Envelope, className: "bg-ink text-paper" },
};

/** Whose move it is, as one round mark. The words beside it say the same. */
export default function HolderMark({ mover, large = false }: { mover: Mover; large?: boolean }) {
  const { icon: MarkIcon, className } = MARK[mover];
  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${large ? "size-10" : "size-8"} ${className}`} aria-hidden="true">
      <MarkIcon size={large ? 20 : 16} weight={mover === "machine" ? "regular" : "bold"} />
    </span>
  );
}

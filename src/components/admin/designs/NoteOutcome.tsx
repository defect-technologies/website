import { ArrowSquareIn, Hammer, Notebook, Prohibit } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { Card } from "@/components/admin/ui";
import type { BoardOption, BoardVerdict } from "@/lib/boards";
import { type NoteReading, partWords, type ReadingItem } from "@/lib/noteReading";

type Context = { verdict: BoardVerdict; options: BoardOption[]; letter: string };

const optionName = (options: BoardOption[], letter: string) => {
  const option = options.find((entry) => entry.letter === letter);
  return option ? `${letter.toUpperCase()}, ${option.name}` : letter.toUpperCase();
};

/** Who acts on a build item: the builder of the chosen design, or the writer of the next three. */
const BUILDS: Record<BoardVerdict, string> = { chose: "The site is built to do this", revise: "The revisions do this", redraw: "The new designs do this" };

function outcomeOf(item: ReadingItem, context: Context): { icon: ReactNode; text: string } {
  if (item.kind === "ban" && item.font) {
    const where = item.font.role ? ` as a ${item.font.role} font` : "";
    return { icon: <Prohibit size={18} aria-hidden="true" />, text: `${item.font.family} is banned${where}. No design uses it again.` };
  }
  if (item.kind === "remark") return { icon: <Notebook size={18} aria-hidden="true" />, text: "Nothing is built from it. The next designs learn from it." };
  if (item.takes) {
    const into = optionName(context.options, context.letter);
    return { icon: <ArrowSquareIn size={18} aria-hidden="true" />, text: `${into} takes the ${partWords(item.takes.part)} of ${optionName(context.options, item.takes.letter)}.${item.asks ? ` ${item.asks}` : ""}` };
  }
  return { icon: <Hammer size={18} aria-hidden="true" />, text: item.asks || `${BUILDS[context.verdict]}.` };
}

/**
 * A decision's note, item by item, each with what is done with it: built, a part taken from another design, kept for
 * the next designs to learn from, or a font banned. A note from before notes were read shows as written.
 */
export default function NoteOutcome({ feedback, reading, context }: { feedback: string; reading: NoteReading | null; context: Context }) {
  if (!feedback) return null;
  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="text-lg font-semibold">What they said</h2>
      {reading ? (
        <ol className="flex flex-col gap-4">
          {reading.items.map((item, index) => {
            const outcome = outcomeOf(item, context);
            return (
              <li key={index} className="flex items-start gap-3">
                <span className="text-ink-soft mt-0.5 shrink-0">{outcome.icon}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <q className="max-w-prose text-pretty">{item.words}</q>
                  <span className="text-ink-soft max-w-prose text-sm text-pretty">{outcome.text}</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="max-w-prose text-pretty whitespace-pre-line">{feedback}</p>
      )}
    </Card>
  );
}

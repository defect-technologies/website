import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import type { Question } from "@/content/welcome";
import LinkedText from "./LinkedText";

export default function QuestionList({ questions }: { questions: Question[] }) {
  return (
    <div className="flex flex-col">
      {questions.map((item) => (
        <details key={item.question} className="group border-ink/10 border-t">
          {/* The hover fill reaches past the text on both sides, so the questions keep the heading's left edge. */}
          <summary className="heading-section text-ink hover:bg-paper-shade/60 focus-visible:outline-ink -mx-2 flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-control px-2 py-3 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
            {item.question}
            <CaretDown size={20} weight="bold" aria-hidden="true" className="text-ink-soft shrink-0 transition-[rotate] duration-150 ease-knife group-open:rotate-180" />
          </summary>
          <p className="text-ink-soft max-w-[60ch] pb-5 text-lg text-pretty">
            <LinkedText>{item.answer}</LinkedText>
          </p>
        </details>
      ))}
    </div>
  );
}

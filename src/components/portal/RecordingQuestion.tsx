import type { ReactNode } from "react";
import { chooseRecordingAction } from "@/app/portal/actions";
import SubmitButton from "@/components/admin/SubmitButton";
import { Card } from "@/components/admin/ui";

type Choice = "agreed" | "declined";

export function RecordingButton({ choice, children }: { choice: Choice; children: ReactNode }) {
  return (
    <form action={chooseRecordingAction}>
      <input type="hidden" name="choice" value={choice} />
      <SubmitButton variant={choice === "agreed" ? "solid" : "soft"}>{children}</SubmitButton>
    </form>
  );
}

/** What an owner agrees to, in the same words wherever we ask, and what they agreed to once they have. */
export function Agreement({ agreed = false }: { agreed?: boolean }) {
  return (
    <p className="text-ink-soft text-pretty">
      When something breaks, a recording shows us what happened so we can fix it. It shows the portal and the editor and how you use them,
      including forms, but never your passwords. {agreed ? "You agreed to this and to our" : "If you agree, you also agree to our"}{" "}
      <a href="/privacy" target="_blank" rel="noopener" className="text-ink decoration-ink/30 hover:decoration-ink underline underline-offset-4">
        privacy policy
      </a>
      .
    </p>
  );
}

/** Stays at the foot of every signed-in page until they answer. Nothing is recorded before a yes, and the portal works the same either way. */
export default function RecordingQuestion() {
  return (
    <div className="sticky bottom-0 mx-auto w-full max-w-5xl px-4 pb-4 sm:px-8">
      <Card as="section" aria-labelledby="recording-question" className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-8 sm:p-6">
        <div className="flex flex-col gap-1">
          <h2 id="recording-question" className="text-xl font-semibold">
            Can we record your visits?
          </h2>
          <Agreement />
        </div>
        <div className="flex shrink-0 gap-2">
          <RecordingButton choice="agreed">I agree</RecordingButton>
          <RecordingButton choice="declined">No thanks</RecordingButton>
        </div>
      </Card>
    </div>
  );
}

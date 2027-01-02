import type { ReactNode } from "react";
import RecordIfAgreed from "@/components/portal/RecordIfAgreed";
import RecordingQuestion from "@/components/portal/RecordingQuestion";
import { ownsASite, recordingChoice } from "@/server/portal/recordingChoice";
import { currentPortalUser } from "@/server/portal/session";

/** Each page checks the sign-in itself. This only adds the recording question, or its answer, around them. */
export default async function SignedInLayout({ children }: { children: ReactNode }) {
  const user = await currentPortalUser();
  const choice = user && (await ownsASite(user.email)) ? await recordingChoice(user.email) : "declined";
  return (
    <>
      <RecordIfAgreed agreed={choice === "agreed"} />
      {children}
      {choice === "unasked" && <RecordingQuestion />}
    </>
  );
}

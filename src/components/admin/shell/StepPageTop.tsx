import type { ReactNode } from "react";
import { pipelinePath } from "@/lib/adminPaths";
import { STEP_LABEL, type Step } from "@/lib/ladder";
import { PageHeader } from "../ui";
import PathBar from "./PathBar";

/**
 * The top of a page that lists everything one step of Pipeline ever made: the way back to that step, on a laptop
 * too because no column shows it, then the page's name.
 */
export default function StepPageTop({ title, step, children }: { title: string; step: Step; children?: ReactNode }) {
  return (
    <>
      <PathBar always crumbs={[{ label: "Pipeline", href: pipelinePath() }, { label: STEP_LABEL[step], href: pipelinePath(step) }]} />
      <PageHeader title={title}>{children}</PageHeader>
    </>
  );
}

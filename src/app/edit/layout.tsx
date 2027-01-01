import { NEVER_RECORDED } from "@/lib/measuredVisit";
import { titleTemplate } from "@/lib/pageTitle";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Edit your site", template: titleTemplate("defect.tech") },
  robots: { index: false, follow: false },
};

export default function EditorRoot({ children }: { children: React.ReactNode }) {
  return <div className={`${NEVER_RECORDED} min-h-svh`}>{children}</div>;
}

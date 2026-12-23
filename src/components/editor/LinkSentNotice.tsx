import { EnvelopeSimple } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { Card } from "@/components/admin/ui";

export default function LinkSentNotice({ children }: { children: ReactNode }) {
  return (
    <Card role="status" className="flex w-full flex-col items-center gap-3 px-6 py-8 text-center">
      <EnvelopeSimple size={32} className="text-ink" aria-hidden="true" />
      <p className="text-lg font-semibold text-balance">Check your email</p>
      <p className="text-ink-soft text-pretty">{children} Nothing after a few minutes? Email hello@defect.tech.</p>
    </Card>
  );
}

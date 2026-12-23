import { Card } from "../admin/ui";

export default function SignedUpCard() {
  return (
    <Card className="flex flex-col gap-3 p-6 sm:p-8" role="status">
      <p className="text-ink text-xl font-semibold">You&rsquo;ve signed up.</p>
      <p className="text-ink-soft text-lg text-pretty">We&rsquo;ll email you within a business day about anything you&rsquo;d like changed. If you have questions before then, write to hello@defect.tech.</p>
    </Card>
  );
}

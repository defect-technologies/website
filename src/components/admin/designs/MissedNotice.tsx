import { Notice } from "@/components/admin/ui";

/** A founder's decision that came after someone else's: it was not applied, and their words are kept. */
export default function MissedNotice({ by }: { by: string }) {
  return (
    <Notice tone="warn">
      {by} picked first, so your pick wasn&apos;t used. We saved your note on the business&apos;s page.
    </Notice>
  );
}

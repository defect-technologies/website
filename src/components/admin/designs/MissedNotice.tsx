import { Notice } from "@/components/admin/ui";

/** A founder's decision that came after someone else's: it was not applied, and their words are kept. */
export default function MissedNotice({ by }: { by: string }) {
  return (
    <Notice tone="warn">
      {by} decided first, so yours was not applied. Any note you wrote is saved on the business.
    </Notice>
  );
}

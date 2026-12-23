import { Card, Section } from "@/components/admin/ui";
import type { WorkStatus } from "@/lib/designerWork";
import type { DesignerBusiness } from "@/server/designers/work";
import { WorkStatusMark } from "./WorkList";

/** Statuses where the designer has decided and waits on us: designs being drawn, or a site being built. */
const WAITING_ON_US: readonly WorkStatus[] = ["designing", "building"];

function Businesses({ title, note, businesses }: { title: string; note?: string; businesses: DesignerBusiness[] }) {
  if (!businesses.length) return null;
  return (
    <Section title={title} count={businesses.length}>
      {note && <p className="text-ink-soft text-sm">{note}</p>}
      <Card>
        <ul className="divide-ink/8 divide-y">
          {businesses.map((business) => (
            <li key={business.id} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3">
              <span className="truncate font-medium">{business.businessName}</span>
              <WorkStatusMark status={business.status} />
            </li>
          ))}
        </ul>
      </Card>
    </Section>
  );
}

/** The designer's businesses that wait on us: those we are working on now, then those whose build failed. */
export default function InTheWorks({ businesses }: { businesses: DesignerBusiness[] }) {
  return (
    <>
      <Businesses title="We're working on these" businesses={businesses.filter((business) => WAITING_ON_US.includes(business.status))} />
      <Businesses title="We couldn't build these" note="A founder will decide whether to try again." businesses={businesses.filter((business) => business.status === "build_failed")} />
    </>
  );
}

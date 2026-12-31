import { Clock } from "@phosphor-icons/react/dist/ssr";
import { ButtonLink } from "@/components/Button";
import { Card } from "@/components/admin/ui";
import { planDate, planHasEnded } from "@/lib/cancellation";
import type { PortalSite } from "@/server/sites/clientSites";

type StoppedSite = Pick<PortalSite, "slug" | "linkCode" | "planEndsAt">;

function whatToDo(site: StoppedSite) {
  if (!planHasEnded(site)) return { text: "You cancelled your plan, so we haven't put your website online. Resume the plan in Billing and we'll carry on.", label: "Open Billing", href: `/portal/billing?site=${site.slug}` };
  const text = `Your plan ended on ${planDate(site.planEndsAt!)}, before your website went online. Start a new plan and we'll carry on where you left off.`;
  return site.linkCode ? { text, label: "Start a new plan", href: `/welcome/${site.linkCode}` } : { text, label: "Open Billing", href: `/portal/billing?site=${site.slug}` };
}

/** For an owner who cancelled before their website went online: why nothing is happening, and how to start again. */
export default function PlanStopped({ site }: { site: StoppedSite }) {
  const { text, label, href } = whatToDo(site);
  return (
    <Card className="flex max-w-2xl flex-col items-start gap-5 p-6 sm:p-8">
      <p className="flex items-start gap-2 text-pretty">
        <Clock size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
        {text}
      </p>
      <ButtonLink href={href}>{label}</ButtonLink>
    </Card>
  );
}

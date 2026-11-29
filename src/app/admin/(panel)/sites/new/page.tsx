import { requireFounder } from "@/server/auth/session";
import type { Metadata } from "next";
import AddSiteForm from "@/components/admin/AddSiteForm";
import StepPageTop from "@/components/admin/shell/StepPageTop";
import { listBusinesses } from "@/server/leads/businesses";

export const metadata: Metadata = { title: "Add a site" };

export default async function AddSitePage() {
  await requireFounder();
  const paid = await listBusinesses({ stage: "paid" });
  const clients = paid.map((business) => ({ id: business.id, name: business.businessName }));

  return (
    <>
      <StepPageTop title="Add a live site" step="live" />
      <AddSiteForm clients={clients} />
    </>
  );
}

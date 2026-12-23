import type { Metadata } from "next";
import { redirect } from "next/navigation";
import PreviewRebuilding from "@/components/welcome/PreviewRebuilding";
import { businessByLinkCode } from "@/server/leads/businesses";

export const metadata: Metadata = { title: "Your preview is offline", robots: { index: false, follow: false } };

type Props = { params: Promise<{ code: string }> };

/** Where /p/<code> sends an owner whose preview is gone or was taken down. Once a new one is built, the link opens it again. */
export default async function RebuildingPage({ params }: Props) {
  const { code } = await params;
  const business = await businessByLinkCode(code);
  if (!business) redirect("/");
  if (!business.previewGoneAt) redirect(`/p/${code}`);
  return <PreviewRebuilding businessName={business.businessName} takenDown={!business.previewUrl} />;
}

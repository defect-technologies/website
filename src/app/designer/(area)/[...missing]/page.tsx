import { notFound } from "next/navigation";
import { requireDesigner } from "@/server/auth/designerSession";

/** An unknown address inside this area shows this area's not-found, with its navigation. */
export default async function MissingDesignerPage() {
  await requireDesigner();
  notFound();
}

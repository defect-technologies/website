import { notFound } from "next/navigation";
import { requireFounder } from "@/server/auth/session";

/** An unknown address inside this area shows this area's not-found, with its navigation. */
export default async function MissingAdminPage() {
  await requireFounder();
  notFound();
}

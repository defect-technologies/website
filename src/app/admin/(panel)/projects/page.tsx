import { redirect } from "next/navigation";

/** The inboxes and the health checks are in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=connections");
}

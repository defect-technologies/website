import { redirect } from "next/navigation";

/** The emails are in Settings; the search and the pace are in its Automation section, and the inboxes in Connections. */
export default function Moved() {
  redirect("/admin/settings?s=emails");
}

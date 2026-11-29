import { redirect } from "next/navigation";

/** The activity log is a section of Settings. */
export default function Moved() {
  redirect("/admin/settings?s=activity");
}

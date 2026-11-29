import { redirect } from "next/navigation";

/** The emails are a section of Settings. */
export default function Moved() {
  redirect("/admin/settings?s=emails");
}

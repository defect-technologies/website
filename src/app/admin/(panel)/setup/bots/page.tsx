import { redirect } from "next/navigation";

/** The bots and their keys are in Settings; the runner's settings are in its Automation section. */
export default function Moved() {
  redirect("/admin/settings?s=connections");
}

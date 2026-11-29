import { redirect } from "next/navigation";

/** The bots are in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=connections");
}

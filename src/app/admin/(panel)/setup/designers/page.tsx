import { redirect } from "next/navigation";

/** The founders and the designers are in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=team");
}

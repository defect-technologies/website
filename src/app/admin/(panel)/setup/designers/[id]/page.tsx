import { redirect } from "next/navigation";

/** A designer opens in place in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=team");
}

import { redirect } from "next/navigation";

/** A founder opens in place in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=team");
}

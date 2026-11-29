import { redirect } from "next/navigation";

/** Money is a section of Settings. */
export default function Moved() {
  redirect("/admin/settings?s=money");
}

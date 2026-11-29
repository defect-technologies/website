import { redirect } from "next/navigation";

/** The critics are in the Build block of Settings. */
export default function Moved() {
  redirect("/admin/settings#build");
}

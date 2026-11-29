import { redirect } from "next/navigation";

/** A founder's taste lessons are with the founder in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=team");
}

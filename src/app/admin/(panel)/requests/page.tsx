import { redirect } from "next/navigation";

/** Requests are in Inbox now. */
export default function Moved() {
  redirect("/admin/inbox");
}

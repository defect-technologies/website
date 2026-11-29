import { redirect } from "next/navigation";

/** Inbox opens the conversations until its own page is built. */
export default function Moved() {
  redirect("/admin/messages");
}

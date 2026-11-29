import { redirect } from "next/navigation";

/** Expenses are in Settings. */
export default function Moved() {
  redirect("/admin/settings?s=money");
}

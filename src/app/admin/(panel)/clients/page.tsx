import { redirect } from "next/navigation";

/** Clients are the Live step of Pipeline. */
export default function Moved() {
  redirect("/admin/pipeline/live");
}

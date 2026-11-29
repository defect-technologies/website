import { redirect } from "next/navigation";

/** Every business is in Pipeline. */
export default function Moved() {
  redirect("/admin/pipeline");
}

import { redirect } from "next/navigation";

/** Open spot checks are on Today; their results are in Settings. */
export default function Moved() {
  redirect("/admin/setup/spot-checks");
}

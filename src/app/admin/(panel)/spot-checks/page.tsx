import { redirect } from "next/navigation";

/** Sites to rate are on Today; the ratings are in Settings. */
export default function Moved() {
  redirect("/admin/settings#check");
}

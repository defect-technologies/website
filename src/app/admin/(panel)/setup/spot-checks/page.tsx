import { redirect } from "next/navigation";

/** The share of sites to rate and the ratings are in the Check block of Settings. */
export default function Moved() {
  redirect("/admin/settings#check");
}

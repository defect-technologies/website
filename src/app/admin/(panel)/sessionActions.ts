"use server";

import { redirect } from "next/navigation";
import { endSession } from "@/server/auth/session";

export async function founderSignOut() {
  await endSession();
  redirect("/admin/sign-in");
}

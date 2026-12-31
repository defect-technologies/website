import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";
import { MOVED_COOKIE, MOVED_PATH } from "@/lib/moved";

const TEN_MINUTES = 10 * 60;

/** Called by an action that moves a business: every founder page then says where it went, until it is opened or dismissed. */
export async function followBusiness(businessId: string) {
  // The browser forgets the business by itself when a founder dismisses it, so its own code may read this cookie.
  (await cookies()).set(MOVED_COOKIE, `${businessId}.${Date.now()}`, { path: MOVED_PATH, sameSite: "lax", httpOnly: false, secure: process.env.NODE_ENV === "production", maxAge: TEN_MINUTES });
}

/** The business to follow, with a `mark` that is new each time an action moves it. */
export async function followedBusiness(): Promise<{ id: string; mark: string } | null> {
  const mark = (await cookies()).get(MOVED_COOKIE)?.value ?? "";
  const id = z.uuid().safeParse(mark.split(".")[0]);
  return id.success ? { id: id.data, mark } : null;
}

import "server-only";
import { cookies } from "next/headers";
import { currentDesigner } from "./designerSession";
import { currentFounder } from "./session";

/** Set by /not-counted, for a host where our sign-in cookies don't reach, such as the one cold email links to. */
export const NOT_COUNTED_COOKIE = "defect_not_counted";

/** One of us, never the business we wrote to: signed in as a founder or a designer, or a browser we marked. */
export async function isOurOwnVisit(): Promise<boolean> {
  if ((await cookies()).get(NOT_COUNTED_COOKIE)?.value === "1") return true;
  return Boolean((await currentFounder()) ?? (await currentDesigner()));
}

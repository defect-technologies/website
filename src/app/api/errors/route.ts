import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { cleanMessage, cleanRoute, cleanStack, DEPLOYED_COMMIT, isCustomerPath } from "@/lib/errorReport";
import { takeSlots } from "@/server/attempts";
import { keepError } from "@/server/errors/store";
import { currentCallerKey } from "@/server/portal/callerKey";
import { currentPortalUser } from "@/server/portal/session";

const DAY_MINUTES = 24 * 60;

const Report = z.object({
  name: z.string().max(200),
  message: z.string().max(2000),
  stack: z.string().max(8000),
  route: z.string().max(500),
  commit: z.string().max(64),
});
type Report = z.infer<typeof Report>;

const nothing = () => new NextResponse(null, { status: 204 });

async function roomFor(caller: string | undefined): Promise<boolean> {
  const perCaller = caller ? [{ bucket: `error-caller|${caller}`, limit: 10, minutes: DAY_MINUTES }] : [];
  return (await takeSlots([...perCaller, { bucket: "error-browser-day", limit: 200, minutes: DAY_MINUTES }])).ok;
}

/** A tab opened before the last deploy runs code that may already be fixed. */
const isCurrent = (report: Report) => report.commit === DEPLOYED_COMMIT && isCustomerPath(report.route);

/** The browser cleaned the report, but anyone can send one, so it is cleaned again. */
const cleaned = ({ name, message, stack, route }: Report) => ({ name: cleanMessage(name).slice(0, 60), message: cleanMessage(message), stack: cleanStack(stack), route: cleanRoute(route) });

/** POST /api/errors: an error in a customer's browser (src/lib/browserErrors.ts). It always gets the same empty answer. */
export async function POST(request: Request) {
  if ((await headers()).get("sec-fetch-site") !== "same-origin") return nothing();
  const parsed = Report.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !isCurrent(parsed.data) || !(await roomFor(await currentCallerKey()))) return nothing();
  await keepError({ report: cleaned(parsed.data), source: "browser", email: (await currentPortalUser())?.email ?? "" });
  return nothing();
}

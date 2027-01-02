import "server-only";
import { reportOf } from "@/lib/errorReport";
import { readSessionToken } from "../auth/signedCookie";
import { PORTAL_SESSION } from "../portal/session";
import { keepError } from "./store";

type FailedRequest = { path: string; route: string; cookies: string };

function cookieNamed(name: string, header: string): string | undefined {
  const pair = header.split(/;\s*/).find((part) => part.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

const clientIn = async (cookies: string) => (await readSessionToken(PORTAL_SESSION, cookieNamed(PORTAL_SESSION.cookie, cookies)))?.sub ?? "";

/** "/portal/(account)/billing/page" is the file. The page is "/portal/billing". */
const pageOf = (file: string) => file.replace(/\/\([^)]+\)/g, "").replace(/\/(?:page|route)$/, "") || "/";

const publicPath = (path: string) => path.split(/[?#]/)[0];

/** Keeping an error never makes a request worse: what goes wrong here is only logged. */
async function quietly(work: () => Promise<void>) {
  try {
    await work();
  } catch (error) {
    console.error("[errors] An error wasn't kept", (error as Error).message);
  }
}

/** An error Next caught in a page, an action or a route. */
export function keepServerError(error: unknown, { path, route, cookies }: FailedRequest): Promise<void> {
  return quietly(async () => {
    const report = reportOf(error, publicPath(path));
    if (report) await keepError({ report: { ...report, route: pageOf(route) }, source: "server", email: await clientIn(cookies) });
  });
}

/** An error our code caught and answered with a sorry, which Next never sees. */
export function keepHandledError(error: unknown, route: string, email = ""): Promise<void> {
  return quietly(async () => {
    const report = reportOf(error, route);
    if (report) await keepError({ report: { ...report, route }, source: "server", email });
  });
}

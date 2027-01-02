import { DEPLOYED_COMMIT, ERROR_REPORTS_PATH, reportOf } from "./errorReport";

const MOST_PER_PAGE = 5;
const sent = new Set<string>();

/** React hides a server error's words from the browser and gives it a digest. The server has already kept that one. */
const keptByServer = (error: unknown) => typeof error === "object" && error !== null && "digest" in error;

/** Sends one error that stopped something on the page. It never throws, and the same error goes once. */
export function reportBrowserError(error: unknown) {
  if (!DEPLOYED_COMMIT || keptByServer(error)) return;
  const report = reportOf(error, window.location.pathname);
  if (!report) return;
  const key = `${report.name}|${report.message}|${report.route}`;
  if (sent.has(key) || sent.size >= MOST_PER_PAGE) return;
  sent.add(key);
  const body = JSON.stringify({ ...report, commit: DEPLOYED_COMMIT });
  fetch(ERROR_REPORTS_PATH, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
}

export function watchForErrors() {
  window.addEventListener("error", (event) => event.error && reportBrowserError(event.error));
  window.addEventListener("unhandledrejection", (event) => reportBrowserError(event.reason));
}

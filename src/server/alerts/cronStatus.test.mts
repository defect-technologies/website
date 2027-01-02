/**
 * The cron routes that answer 500 when their work partly failed, so Healthchecks hears of it.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });
process.env.CRON_SECRET = "test-cron-secret";
delete process.env.HC_PING_KEY;

let reports: Record<string, string> = {};
let uncounted: string[] = [];
let down: string[] = [];
let undeleted: string[] = [];
const stand = (path: string, namedExports: Record<string, unknown>) => mock.module(new URL(path, import.meta.url).href, { namedExports });
stand("../reports/monthlyReport.ts", { sendMonthlyReports: async () => reports });
stand("./analyticsSpend.ts", { checkAnalyticsSpend: async () => ({ failed: uncounted }) });
stand("./siteCheck.ts", { checkSites: async () => ({ down }) });
stand("../leads/retention.ts", { applyRetention: async () => ({ failed: undeleted }) });
stand("../errors/store.ts", { deleteOldErrors: async () => 0 });

const statusOf = async (name: string) => {
  const { GET } = await import(new URL(`../../app/api/cron/${name}/route.ts`, import.meta.url).href);
  return (await GET(new Request("https://defect.tech", { headers: { authorization: "Bearer test-cron-secret" } }))).status;
};

const statuses = async () => [await statusOf("monthly-report"), await statusOf("analytics-spend"), await statusOf("site-check"), await statusOf("retention")];

test("the monthly report, the analytics count, the site check and the deletions answer 500 only when something failed", async () => {
  reports = { acme: "sent" };
  assert.deepEqual(await statuses(), [200, 200, 200, 200]);
  reports = { acme: "sent", other: "failed" };
  uncounted = ["acme"];
  down = ["acme"];
  undeleted = ["acme"];
  assert.deepEqual(await statuses(), [500, 500, 500, 500]);
});

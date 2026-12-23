import assert from "node:assert/strict";
import { test } from "node:test";
import { reportBody, reportSubject } from "./monthlyReport";
import { insights, type SiteAnalytics } from "./siteAnalytics";

type Taps = [call: number, directions: number, email: number, book: number];

function month([call, directions, email, book]: Taps, { before = 0, google = 0, visitors = 40 } = {}): SiteAnalytics {
  return {
    days: [],
    visitors: { now: visitors, before: visitors },
    pageviews: { now: visitors, before: visitors },
    actions: { Call: { now: call, before }, Directions: { now: directions, before: 0 }, Email: { now: email, before: 0 }, Book: { now: book, before: 0 } },
    pages: [],
    sources: [],
    actionPages: [],
    actionSources: google ? [{ label: "Google", count: google }] : [],
    week: [],
  };
}

const report = (data: SiteAnalytics) => reportBody(data, { firstName: "Pat", siteName: "Sunrise", dashboardUrl: "https://defect.tech/portal", month: "March", earlier: "February" });

test("the report counts taps, not people", () => {
  const data = month([2, 1, 1, 0], { before: 2 });
  assert.match(report(data), /Your buttons were tapped 4 times: 2 on Call, 1 on Directions, 1 on Email and 0 on Book\. That's 2 more than in February\./);
  assert.equal(reportSubject(data, "March"), "Your website in March: 4 taps on your buttons");
  assert.doesNotMatch(report(data), /reached you/);
});

test("one tap and one visitor read as singular", () => {
  assert.equal(reportSubject(month([1, 0, 0, 0]), "March"), "Your website in March: 1 tap on your buttons");
  assert.equal(reportSubject(month([0, 0, 0, 0], { visitors: 1 }), "March"), "Your website in March: 1 person visited");
  assert.match(report(month([1, 0, 0, 0])), /tapped 1 time:/);
});

test("a month without taps says so and leads with visitors", () => {
  assert.match(report(month([0, 0, 0, 0])), /Nobody tapped call, directions, email or book\./);
  assert.equal(reportSubject(month([0, 0, 0, 0]), "March"), "Your website in March: 40 people visited");
});

test("a main source is named only with at least five taps and half of them", () => {
  const few = month([20, 0, 0, 0], { google: 2 });
  assert.doesNotMatch(report(few), /Google/);
  assert.equal(insights(few, 30).some((item) => item.title.includes("Google")), false);
  const most = month([5, 0, 0, 0], { google: 3 });
  assert.match(report(most), /Most of those taps came from Google\./);
  assert.ok(insights(most, 30).some((item) => item.title === "Google brings most of your taps"));
});

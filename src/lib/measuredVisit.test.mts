import assert from "node:assert/strict";
import { test } from "node:test";
import { CLICK_PAGES, isMeasuredPath, isRecordedPath, scrubProperties } from "./measuredVisit";

test("our own tools are never counted, and everywhere a client goes is", () => {
  for (const path of ["/admin", "/admin/leads/4", "/designer"]) assert.equal(isMeasuredPath(path), false, path);
  for (const path of ["/", "/start", "/welcome/abc", "/portal", "/portal/open", "/edit/open", "/administer"]) assert.equal(isMeasuredPath(path), true, path);
});

test("private codes, tokens and titles never leave the browser, and campaign tags do", () => {
  const sent = scrubProperties({
    title: "Sunrise Bakery's new website",
    $current_url: "https://defect.tech/welcome/k3yc0de/done?session_id=cs_live_1&utm_source=email#checkout",
    $pathname: "/welcome/k3yc0de/done",
    $referrer: "https://defect.tech/portal/open?token=secret",
    $elements: [{ attr__href: "/p/k3yc0de", $el_text: "Ready? Start" }],
    monthly_price: 79,
  });
  assert.deepEqual(sent, {
    $current_url: "https://defect.tech/welcome/[code]/done?utm_source=email#checkout",
    $pathname: "/welcome/[code]/done",
    $referrer: "https://defect.tech/portal/open",
    $elements: [{ attr__href: "/p/[code]", $el_text: "Ready? Start" }],
    monthly_price: 79,
  });
});

test("clicks are recorded only on pages that read the same for everyone", () => {
  const records = (url: string) => CLICK_PAGES.some((page) => page.test(url));
  for (const url of ["https://defect.tech/", "https://defect.tech/start?utm_source=email", "https://defect.tech/call#top"]) assert.ok(records(url), url);
  for (const url of ["https://defect.tech/welcome/abc", "https://defect.tech/portal", "https://defect.tech/starter"]) assert.ok(!records(url), url);
});

test("only the portal is ever recorded", () => {
  for (const path of ["/portal", "/portal/account"]) assert.equal(isRecordedPath(path), true, path);
  for (const path of ["/", "/start", "/welcome/abc", "/edit/open", "/admin", "/portals"]) assert.equal(isRecordedPath(path), false, path);
});

test("a recording's compressed data is sent exactly as it is", () => {
  const compressed = [{ type: 2, data: "\u001f\u008b?k=\u0003/p/\u0000x" }];
  assert.deepEqual(scrubProperties({ $snapshot_data: compressed, $current_url: "/p/abc" }), { $snapshot_data: compressed, $current_url: "/p/[code]" });
});

/**
 * The welcome page says what the old website did that the new one doesn't before it asks for payment, and an owner
 * whose preview was taken down is told so.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import * as react from "react";
import { renderToStaticMarkup } from "react-dom/server";

let lead: Record<string, unknown> = {};
let losses: string[] = [];
const blank = { defaultExport: () => null };

mock.module("server-only", { namedExports: {} });
mock.module("@/server/leads/businesses", { namedExports: { businessByLinkCode: async () => lead } });
mock.module("@/server/leads/previewLiveness", { namedExports: { goneForVisitor: async () => Boolean(lead.previewGoneAt) } });
mock.module("@/server/leads/oldSiteLosses", { namedExports: { oldSiteLossesFor: async () => losses } });
mock.module("@/server/env", { namedExports: { env: { stripePublishableKey: () => "" } } });
mock.module("@/server/integrations/domain", { namedExports: { launchDomainOf: () => null, freeLaunchAddress: () => "poppy.defect.tech" } });
mock.module("@/server/leads/priceArm", { namedExports: { monthlyPriceOf: () => 59 } });
for (const path of ["SiteNav", "SiteFooter", "PaintedHeadline", "SellerDetails", "welcome/PlanDetails", "welcome/SignUpSteps", "welcome/SitePreviewFrame", "welcome/WelcomeOpened", "welcome/WelcomeVideo"]) {
  mock.module(`@/components/${path}`, path === "welcome/PlanDetails" ? { namedExports: { IncludedList: () => null, QuestionList: () => null } } : blank);
}
mock.module("@/components/welcome/PlanCheckout", blank);
(globalThis as { React?: unknown }).React = react;

const { default: WelcomePage } = await import("./page");

const render = async () => renderToStaticMarkup(await WelcomePage({ params: Promise.resolve({ code: "abcd" }) }));
const business = { businessName: "Poppy", slug: "poppy", previewUrl: "https://poppy.preview.defect.tech", previewGoneAt: null, paidAt: null };

test("the losses are listed before the checkout, and hidden when there are none", async () => {
  lead = business;
  losses = ["The message form on your current website."];
  assert.match(await render(), /Not on your new website[\s\S]*The message form[\s\S]*id="checkout"/);
  losses = [];
  assert.doesNotMatch(await render(), /Not on your new website/);
});

test("a preview that was taken down says so, and one being rebuilt says that", async () => {
  lead = { ...business, previewUrl: "", previewGoneAt: new Date() };
  assert.match(await render(), /We took down the new website we made for/);
  lead = { ...business, previewGoneAt: new Date() };
  assert.match(await render(), /offline while we build it again/);
});

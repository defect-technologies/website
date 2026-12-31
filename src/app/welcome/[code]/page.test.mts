/**
 * The welcome page says what happens after paying, what the price buys and the refund rule before it asks for payment.
 * It also says what the old website did that the new one doesn't, and tells an owner whose preview was taken down.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import * as react from "react";
import { renderToStaticMarkup } from "react-dom/server";

let lead: Record<string, unknown> = {};
let losses: string[] = [];
let monthlyPrice = 59;
let ownDomain: string | null = null;
const blank = { defaultExport: () => null };

mock.module("server-only", { namedExports: {} });
mock.module("@/server/leads/businesses", { namedExports: { businessByLinkCode: async () => lead } });
mock.module("@/server/leads/previewLiveness", { namedExports: { goneForVisitor: async () => Boolean(lead.previewGoneAt) } });
mock.module("@/server/leads/oldSiteLosses", { namedExports: { oldSiteLossesFor: async () => losses } });
mock.module("@/server/env", { namedExports: { env: { stripePublishableKey: () => "" } } });
mock.module("@/server/integrations/domain", { namedExports: { launchDomainOf: () => ownDomain, freeLaunchAddress: () => "poppy.defect.tech" } });
mock.module("@/server/leads/priceArm", { namedExports: { monthlyPriceOf: () => monthlyPrice } });
for (const path of ["SiteNav", "PaintedHeadline", "welcome/SitePreviewFrame", "welcome/WelcomeOpened", "welcome/WelcomeVideo"]) {
  mock.module(`@/components/${path}`, blank);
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

/** The page's words without its tags, so a link in the middle of a sentence doesn't break the match. */
const words = async () => (await render()).replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");

test("signing up is two steps, with no sign-in step, and each kind of address has its own going-live text", async () => {
  lead = business;
  ownDomain = null;
  assert.equal((await render()).match(/<ol[\s\S]*?<\/ol>/)?.[0].match(/<li/g)?.length, 2);
  assert.match(await words(), /Ask for changes[\s\S]*Your website goes live/);
  assert.match(await words(), /online at poppy\.defect\.tech\. You can connect your own domain later/);
  assert.doesNotMatch(await words(), /Sign in to your portal/);

  ownDomain = "poppyflorist.example";
  assert.match(await words(), /help you connect poppyflorist\.example to it/);
  assert.doesNotMatch(await words(), /poppy\.defect\.tech/);
  ownDomain = null;
});

test("what they get is headed with the price this business was offered", async () => {
  lead = business;
  for (const price of [59, 79]) {
    monthlyPrice = price;
    assert.match(await words(), new RegExp(`What you get for \\$${price} a month`));
  }
  monthlyPrice = 59;
  const text = await words();
  for (const item of ["Your website", "Hosting", "Updates by email", "Website editor", "Monthly report"]) assert.ok(text.includes(item), item);
});

test("a first-time client sees the guarantee by the price and in the FAQs, with the Terms linked", async () => {
  lead = business;
  const text = await words();
  assert.match(text, /within 7 days of paying and we’ll refund 100% of your payment/);
  assert.match(text, /Later payments aren’t refunded unless our Terms or the law require it/);
  assert.match(text, /Can I get my money back\?/);
  assert.match(await render(), /href="\/terms#fees-7"/);
});

test("a returning client is told payments aren't refunded, and sees no guarantee anywhere", async () => {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  lead = { ...business, paidAt: yesterday, planEndsAt: yesterday };
  const text = await words();
  assert.match(text, /Payments aren’t refunded unless our Terms or the law require it/);
  assert.doesNotMatch(text, /7 days|first week|money back|100%/i);
});

test("the seller's legal name stays on the page without the seller paragraphs", async () => {
  lead = business;
  assert.match(await words(), /Defect Technologies, California/);
  assert.doesNotMatch(await words(), /California general partnership/);
});

test("the seller's name and address show in the checkout section, with how to get them by email", async () => {
  const checkout = (await words()).split("Start your plan").at(-1) ?? "";
  assert.match(checkout, /Defect Technologies\s*PO Box 18557, Los Angeles, CA 90018\s*To get our name and address by email, write to hello@defect\.tech/);
});

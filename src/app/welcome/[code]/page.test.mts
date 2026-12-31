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
mock.module("@/server/leads/priceArm", { namedExports: { monthlyPriceOf: () => monthlyPrice } });
for (const path of ["SiteNav", "PaintedHeadline", "welcome/SitePreviewFrame", "welcome/WelcomeOpened", "welcome/WelcomeVideo"]) {
  mock.module(`@/components/${path}`, blank);
}
mock.module("@/server/integrations/domain", { namedExports: { launchDomainOf: () => ownDomain, freeLaunchAddress: () => "poppy.defect.tech" } });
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

test("signing up is two steps that end with being done, with no sign-in step and no address to connect", async () => {
  lead = business;
  const steps = (await render()).match(/<ol[\s\S]*?<\/ol>/)?.[0] ?? "";
  assert.equal(steps.match(/<li/g)?.length, 2);
  assert.match(steps, /Ask for changes[\s\S]*such as wording or photos, and we will make the changes\.[\s\S]*Your website goes live[\s\S]*You’re done\./);
  assert.doesNotMatch(steps, /domain|defect\.tech|portal/i);
});

test("an owner with a domain is told it keeps its old website until they connect it", async () => {
  lead = business;
  ownDomain = "poppyflorist.example";
  const steps = (await render()).match(/<ol[\s\S]*?<\/ol>/)?.[0] ?? "";
  ownDomain = null;
  assert.equal(steps.match(/<li/g)?.length, 3);
  assert.match(steps, /poppyflorist\.example keeps showing your old website for now[\s\S]*Connect your domain[\s\S]*You’re done\./);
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

/** Everything from the checkout's heading to the end of the page's main part, and then the footer. */
async function checkoutAndFooter() {
  const [main, footer = ""] = (await render()).split("<footer");
  return { checkout: main.split("Start your plan").at(-1) ?? "", footer };
}

test("the checkout has no contact line or seller block, and the footer has the seller's name and address once", async () => {
  lead = business;
  const { checkout, footer } = await checkoutAndFooter();
  assert.doesNotMatch(checkout, /Have a question|Defect Technologies|PO Box/);
  assert.match(footer, /Defect Technologies<\/span><span[^>]*>PO Box 18557, Los Angeles, CA 90018/);
  assert.equal(footer.match(/Defect Technologies/g)?.length, 1);
  assert.doesNotMatch(footer, /California general partnership/);
});

test("the seller's name and address are as large as the offer's text", async () => {
  lead = business;
  const offerSize = /<p class="[^"]*\btext-xl\b[^"]*">For \$/;
  const sellerSize = /<p class="[^"]*\btext-xl\b[^"]*"><span[^>]*>Defect Technologies/;
  const html = await render();
  assert.match(html, offerSize);
  assert.match(html, sellerSize);
});

test("the page doesn't offer our address by email", async () => {
  lead = business;
  assert.doesNotMatch(await words(), /name and address by email/);
});

test("the five pictures are decorative, and are finished in the page's HTML", async () => {
  lead = business;
  const html = (await render()).match(/aria-labelledby="plan"[\s\S]*?<\/section>/)?.[0] ?? "";
  for (const kind of ["website", "hosting", "updates", "editor", "report"]) {
    assert.match(html, new RegExp(`aria-hidden="true"[^>]*>(?:(?!</li>)[\\s\\S])*/paint/welcome/${kind}-ground\\.webp`), kind);
  }
  assert.doesNotMatch(html, /opacity:\s*0|opacity-0/);
});

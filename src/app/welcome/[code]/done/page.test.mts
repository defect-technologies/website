import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const lead = { slug: "poppy", businessName: "Poppy Florist", ownerEmail: "owner@example.com", paidAt: null as Date | null };
let status = "unknown";
let paidWithOwnerAddress = true;
let ownDomain: string | null = null;
mock.module("server-only", {});
mock.module("next/navigation", {
  namedExports: {
    notFound: () => {
      throw new Error("not found");
    },
    redirect: (url: string) => {
      throw new Error(`redirected to ${url}`);
    },
    usePathname: () => "/welcome/abcd/done",
  },
});
mock.module("@/server/leads/businesses", { namedExports: { businessByLinkCode: async () => lead } });
mock.module("@/server/integrations/stripe", { namedExports: { finishWelcomeCheckout: async () => status, paidWith: async () => paidWithOwnerAddress } });
mock.module("@/server/integrations/domain", { namedExports: { launchDomainOf: () => ownDomain, freeLaunchAddress: () => "poppy.defect.tech" } });
mock.module("@/components/SiteNav", { defaultExport: () => null });
mock.module("@/components/SiteFooter", { defaultExport: () => null });
mock.module("@/components/PaintedHeadline", { defaultExport: () => null });

const { default: SignedUpPage } = await import("./page");
const render = async () => renderToString(createElement("div", null, await SignedUpPage({ params: Promise.resolve({ code: "abcd" }), searchParams: Promise.resolve({ session_id: "cs_test_x" }) })));

test("an unreadable checkout asks the owner not to pay again", async () => {
  const html = await render();
  assert.match(html, /confirming your payment/);
  assert.match(html, /don’t pay again/);
  assert.doesNotMatch(html, /owner@example\.com/);
});

test("an open checkout goes back to the form", async () => {
  status = "open";
  await assert.rejects(render, /redirected to \/welcome\/abcd#checkout/);
});

test("only the checkout that was just verified shows the sign-in address", async () => {
  status = "complete";
  assert.match(await render(), /owner@example\.com/);

  status = "invalid";
  lead.paidAt = new Date();
  const html = await render();
  assert.match(html, /Open my portal/);
  assert.doesNotMatch(html, /owner@example\.com/);
});

test("a checkout paid with another address isn't shown the account's address", async () => {
  status = "complete";
  paidWithOwnerAddress = false;
  const html = await render();
  assert.match(html, /the email already on your account/);
  assert.doesNotMatch(html, /owner@example\.com/);
});

test("after paying, the last step says where the website goes live", async () => {
  status = "complete";
  assert.match(await render(), /and we will make the changes\.[\s\S]*online at poppy\.defect\.tech\. You can connect your own domain later/);

  ownDomain = "poppyflorist.example";
  const html = await render();
  assert.match(html, /poppyflorist\.example keeps showing your old website for now[\s\S]*so poppyflorist\.example opens your new website/);
  assert.doesNotMatch(html, /You’re done/);
});

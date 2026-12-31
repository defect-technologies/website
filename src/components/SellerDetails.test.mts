import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

mock.module("server-only", {});

const { default: SellerDetails } = await import("./SellerDetails");
const render = () => renderToString(createElement(SellerDetails));

test("the seller's name and the refund rule show, and the address only when it is set", () => {
  delete process.env.BUSINESS_STREET_ADDRESS;
  assert.match(render(), /a California general partnership/);
  assert.match(render(), /first payment back within 7 days/);
  assert.match(render(), /aren’t refunded/);
  assert.doesNotMatch(render(), /Example Street/);

  process.env.BUSINESS_STREET_ADDRESS = "1 Example Street, Sampleton, CA 00000";
  assert.match(render(), /1 Example Street/);
});

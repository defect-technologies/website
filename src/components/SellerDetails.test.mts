import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

mock.module("server-only", {});

const { default: SellerDetails } = await import("./SellerDetails");
const render = () => renderToString(createElement(SellerDetails));

test("the seller's name, mailing address and refund rule show", () => {
  assert.match(render(), /a California general partnership/);
  assert.match(render(), /PO Box 18557, Los Angeles, CA 90018/);
  assert.match(render(), /first payment back within 7 days/);
  assert.match(render(), /aren’t refunded/);
});

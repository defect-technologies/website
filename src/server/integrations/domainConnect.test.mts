import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { mock, test } from "node:test";
import { decodeJwt, decodeProtectedHeader } from "jose";

mock.module("server-only", { namedExports: {} });
const { applyUrl, signedQuery } = await import("./domainConnect");
const { porkbunAuthorizeUrl } = await import("./porkbunConnect");

// The signed example in the Domain Connect spec (Domain Connect Spec Draft.adoc, "Digitally Sign Requests").
const SPEC_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA18SgvpmeasN4BHkkv0SBjAzIc4grYLjiAXRtNiBUiGUDMeTzQrKTsWvy9NuxU1dIHCZy9o1CrKNg5EzLIZLNyMfI6qiXnM+HMd4byp97zs/3D39Q8iR5poubQcRaGozWx8yQpG0OcVdmEVcTfyR/XSEWC5u16EBNvRnNAOAvZYUdWqVyQvXsjnxQot8KcK0QP8iHpoL/1dbdRy2opRPQ2FdZpovUgknybq/6FkeDtW7uCQ6Mvu4QxcUa3+WP9nYHKtgWip/eFxpeb+qLvcLHf1h0JXtxLVdyy6OLk3f2JRYUX2ZZVDvG3biTpeJz6iRzjGg6MfGxXZHjI8weDjXrJwIDAQAB";
const SPEC_SIG =
  "V2te9zWMU7G3plxBTsmYSJTvn2vzMvNwAjWQ+wTe91DxuJhdVf4cVc4vZBYfEYV7u5d7PzTO7se7OrkhyiB7TpoJJW1yB5qHR7HKM5SZldUsdtg5+1SzEtIX0Uq8b2mCmQF/uJGXpqCyFrEajvpTM7fFKPk1kuctmtkjV7+ATcvNPLWY7KyE4+qc8jpfN61cP5l8iA4krAa3+fTro5cmWR8YUJ5yrnRs6KT4b5D71HFvOUk0sGEUddUUlsyRQKRHUFN6HjEya50YDHfZJlYHkHlK0xX6Yqeii9QZ2I35U9eJbSvZGQko5beqviWFXdsVDbvd3DYcbSHgJq9/XoMTTw==";

/** How a DNS provider checks a link: the key's base64 DER from our TXT record, over the query before key and sig. */
function providerAccepts(url: string, publicKeyDer: string): boolean {
  const query = url.slice(url.indexOf("?") + 1);
  const [signed, rest] = query.split("&key=");
  const signature = decodeURIComponent(new URLSearchParams(rest).get("sig") ?? "");
  const key = createPublicKey({ key: Buffer.from(publicKeyDer, "base64"), format: "der", type: "spki" });
  return verify("RSA-SHA256", Buffer.from(signed), key, Buffer.from(signature, "base64"));
}

const derOf = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("base64");

test("the spec's own signed example passes the check our links are made for", () => {
  assert.ok(providerAccepts(`https://x/apply?a=1&b=2&ip=10.10.10.10&domain=example.net&key=_dcpubkeyv1&sig=${encodeURIComponent(SPEC_SIG)}`, SPEC_KEY));
});

test("an apply link is signed over its query, with sig last, and a changed value fails the check", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.DOMAIN_CONNECT_PRIVATE_KEY = privateKey.export({ format: "pem", type: "pkcs8" }).toString().replace(/\n/g, "\\n");
  const call = { groups: ["site", "verify-www"], variables: { verifywww: "www.blackheronlabs.com,b528bcfca357ac84702d" } };
  const url = applyUrl({ name: "GoDaddy", urlSyncUX: "https://dcc.godaddy.com/manage" }, "blackheronlabs.com", call, "https://defect.tech/portal/domain-connected", "black-heron-labs");
  assert.match(url, /^https:\/\/dcc\.godaddy\.com\/manage\/v2\/domainTemplates\/providers\/defect\.tech\/services\/website\/apply\?domain=blackheronlabs\.com&groupId=site%2Cverify-www&/);
  assert.match(url, /&key=_dcpubkeyv1&sig=[^&]+$/);
  assert.ok(providerAccepts(url, derOf(publicKey)));
  assert.ok(!providerAccepts(url.replace("black-heron-labs", "someone-else"), derOf(publicKey)));
  assert.equal(signedQuery("a=1", privateKey.export({ format: "pem", type: "pkcs8" }).toString()).split("&")[0], "a=1");
});

test("a Porkbun request is an HS256 JWT holding the domain, the records and where to come back", async () => {
  process.env.PORKBUN_DNS_CONNECT_CLIENT_ID = "client-id";
  process.env.PORKBUN_DNS_CONNECT_SECRET = "client-secret";
  const records = [{ host: "blackheronlabs.com", type: "A" as const, name: "@", value: "76.76.21.21" }];
  const url = await porkbunAuthorizeUrl("blackheronlabs.com", records, "https://defect.tech/portal/domain-connected", "black-heron-labs");
  const request = new URL(url).searchParams.get("request") ?? "";
  assert.equal(decodeProtectedHeader(request).alg, "HS256");
  const claims = decodeJwt(request);
  assert.equal(claims.iss, "client-id");
  assert.equal(claims.domain, "blackheronlabs.com");
  assert.equal(claims.state, "black-heron-labs");
  assert.ok(Number(claims.exp) - Number(claims.iat) <= 3600);
  assert.deepEqual(claims.records, [{ type: "A", host: "@", content: "76.76.21.21", ttl: 3600, replace: true }]);
});

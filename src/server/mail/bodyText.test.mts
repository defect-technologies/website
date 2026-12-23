/**
 * What the admin keeps of a message's body.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

mock.module("server-only", {});
const { bodyText } = await import("./bodyText");

const encoded = (text: string) => ({ data: Buffer.from(text, "utf8").toString("base64url") });
const text = (value: string) => ({ mimeType: "text/plain", body: encoded(value) });
const photo = (filename: string) => ({ mimeType: "image/jpeg", filename, body: { attachmentId: "a1" } });

describe("bodyText", () => {
  it("joins every text in order and marks a picture between them", () => {
    const payload = { mimeType: "multipart/mixed", parts: [text("Use this one."), photo("front.jpg"), text("And the hours are 9 to 5."), photo("logo.jpg")] };
    assert.equal(bodyText(payload), "Use this one.\n\n[image: front.jpg]\n\nAnd the hours are 9 to 5.");
  });

  it("turns an HTML message into lines with real characters", () => {
    const html = "<html><head><title>x</title></head><style>p { color: red }</style><div>Fish &amp; chips</div><div>We&#39;re open</div></html>";
    assert.equal(bodyText({ mimeType: "text/html", body: encoded(html) }), "Fish & chips\nWe're open");
  });

  it("reads a large broken HTML message quickly", () => {
    const broken = ["<", "<!--", "<style>", "<br ", "\n \t", "<a <b "].map((piece) => piece.repeat(200_000));
    const started = performance.now();
    for (const html of broken) bodyText({ mimeType: "text/html", body: encoded(`<p>Hello</p>${html}`) });
    assert.ok(performance.now() - started < 3000);
    assert.match(bodyText({ mimeType: "text/html", body: encoded(`<p>Hello</p>${broken[1]}`) }), /^Hello/);
  });

  it("leaves out what HTML hides and keeps one empty line between paragraphs", () => {
    const html = "<!-- <p>no</p> --><SCRIPT>no()</script><div>One</div>\n\n\n\n<div>Two</div><!-- open";
    assert.equal(bodyText({ mimeType: "text/html", body: encoded(html) }), "One\n\nTwo\n<!-- open");
  });

  it("takes the plain alternative and leaves attached messages out", () => {
    const payload = {
      mimeType: "multipart/mixed",
      parts: [{ mimeType: "multipart/alternative", parts: [text("plain"), { mimeType: "text/html", body: encoded("<p>html</p>") }] }, { mimeType: "message/rfc822", parts: [text("old mail")] }],
    };
    assert.equal(bodyText(payload), "plain");
  });

  it("removes NUL bytes, which the database refuses", () => {
    assert.equal(bodyText(text("a\u0000b")), "ab");
  });
});

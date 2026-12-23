import assert from "node:assert/strict";
import { test } from "node:test";
import * as configModule from "../../next.config";

/** The config compiles to CommonJS here, which wraps its default export once more. */
const loaded = configModule.default as typeof configModule.default & { default?: typeof configModule.default };
const nextConfig = loaded.default ?? loaded;

test("every page refuses foreign frames and the painted images are cached for a day", async () => {
  const rules = await nextConfig.headers!();
  const valueFor = (source: string, key: string) => rules.find((rule) => rule.source === source)?.headers.find((header) => header.key === key)?.value;
  assert.equal(valueFor("/:path*", "Content-Security-Policy"), "frame-ancestors 'self'");
  assert.equal(valueFor("/:path*", "X-Content-Type-Options"), "nosniff");
  for (const source of ["/paint/:file*", "/team/:file*"]) assert.match(valueFor(source, "Cache-Control") ?? "", /max-age=86400/);
});

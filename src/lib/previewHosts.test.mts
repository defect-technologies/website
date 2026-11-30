import assert from "node:assert/strict";
import { test } from "node:test";
import { isPreviewHost } from "./previewHosts";

test("a preview is a Vercel deployment's own address or its clean alias, and nothing else", () => {
  assert.ok(isPreviewHost("defect-previews-abc123-defect-technologies.vercel.app"));
  assert.ok(isPreviewHost("acme-plumbing-3f9c2ab.preview.defect.tech"));
  assert.ok(!isPreviewHost("preview.defect.tech.evil.example"));
  assert.ok(!isPreviewHost("defect.tech"));
});

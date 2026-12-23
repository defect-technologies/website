import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

mock.module("server-only", { namedExports: {} });
const { diagnose } = await import("./diagnose");

describe("diagnose", () => {
  it("tells a launch whose site fails its checks from one the build computer couldn't check", () => {
    const site = diagnose("Not launching: site-acme fails its checks on site-kit 0.21.0. Rebuild it with a note, then launch again.", "launch");
    assert.match(site.ask, /^The site fails its quality checks .*press Retry launch\.$/);
    assert.equal(site.fixer, "either");

    const machine = diagnose("Not launching: the launch check couldn't run on this machine (exit 3). The site isn't at fault.", "launch");
    assert.match(machine.ask, /^The launch couldn't run on the build computer/);
    assert.equal(machine.fixer, "claude");
  });
});

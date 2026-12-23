import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = (name: string) => readFileSync(`.github/workflows/${name}.yml`, "utf8");

test("a skipped run takes no concurrency group, so it cannot cancel a running deploy", () => {
  const deploy = workflow("deploy-boris-pushes");
  assert.doesNotMatch(deploy, /^concurrency:/m);
  assert.match(deploy, /^ {4}concurrency:\n {6}group: production-deploy\n {6}cancel-in-progress: false$/m);
});

test("the jobs that read secrets run in the production environment", () => {
  for (const name of ["deploy-boris-pushes", "backup-database"]) assert.match(workflow(name), /^ {4}environment: production$/m, name);
});

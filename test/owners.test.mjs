import assert from "node:assert/strict";
import test from "node:test";
import { checkOwners } from "../skills/pq-scan/owners.mjs";

test("accepts disjoint owners that cover every candidate outside tests", () => {
  const owners = { keys: ["src/auth"], transport: ["deploy", "src/server.ts"] };
  const candidates = [
    { path: "src/auth/tokens.ts", test: false },
    { path: "deploy/nginx.conf", test: false },
    { path: "src/server.ts", test: false },
    { path: "test/tokens.test.ts", test: true },
  ];
  assert.deepEqual(checkOwners(owners, candidates), []);
});

test("refuses a path two readers own, nested or equal", () => {
  const errors = checkOwners({ keys: ["src/auth/"], tokens: ["./src"], deps: ["src/auth"] });
  assert.equal(errors.filter((e) => e.startsWith("overlap:")).length, 3);
});

test("names a file with candidates that no reader owns", () => {
  const errors = checkOwners({ keys: ["src/auth"] }, [{ path: "scripts/gen-key.sh", test: false }]);
  assert.deepEqual(errors, ["unowned: scripts/gen-key.sh has candidates and no reader"]);
});

test("refuses a path outside the repository and an empty list", () => {
  const errors = checkOwners({ keys: ["../elsewhere"], tokens: [] });
  assert.equal(errors.length, 2);
});

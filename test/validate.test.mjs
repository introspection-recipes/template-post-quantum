import assert from "node:assert/strict";
import test from "node:test";
import { validateFindings } from "../skills/pq-scan/validate.mjs";
import { finding } from "./helpers.mjs";

test("accepts a well-formed finding", () => {
  assert.deepEqual(validateFindings([finding()]), []);
});

test("refuses high without a confirmed, on-by-default finding", () => {
  const errors = validateFindings([finding({ band: "high", on_by_default: false })]);
  assert.ok(errors.some((e) => e.includes("high needs on_by_default")));
  const unverified = validateFindings([finding({ band: "high", verdict: "unverified", check: "Read the issuer config" })]);
  assert.ok(unverified.some((e) => e.includes("high needs a confirmed finding")));
});

test("ties the threat to the role and info to hybrid uses", () => {
  assert.ok(validateFindings([finding({ threat: "harvest_now_decrypt_later" })]).some((e) => e.includes("forgery")));
  assert.ok(validateFindings([finding({ status: "hybrid", threat: "none" })]).some((e) => e.includes("is info")));
  assert.deepEqual(validateFindings([finding({ status: "hybrid", band: "info", threat: "none", family: "hybrid" })]), []);
});

test("requires a check for an unverified finding and a line for a confirmed one", () => {
  assert.ok(validateFindings([finding({ verdict: "unverified" })]).some((e) => e.includes(".check")));
  assert.ok(validateFindings([finding({ places: [{ path: "src/a.ts" }] })]).some((e) => e.includes("cites a line")));
});

test("refuses paths outside the repository and anything shaped like key material", () => {
  assert.ok(validateFindings([finding({ places: [{ path: "../etc/passwd", line: 1 }] })]).some((e) => e.includes("repository-relative")));
  const leaked = finding({ trusted_by: "key " + "A".repeat(48) });
  assert.ok(validateFindings([leaked]).some((e) => e.includes("long encoded value")));
});

test("requires reach, and leaves switching an outside party to a person", () => {
  assert.ok(validateFindings([finding({ reach: undefined })]).some((e) => e.includes(".reach")));
  const outside = finding({ reach: "public", target: { kind: "switch_to_pq", summary: "Sign with ML-DSA-65" } });
  assert.ok(validateFindings([outside]).some((e) => e.includes("switching an outside party")));
  assert.deepEqual(validateFindings([finding({ target: { kind: "switch_to_pq", summary: "Sign with ML-DSA-65" } })]), []);
});

test("refuses duplicate ids", () => {
  assert.ok(validateFindings([finding(), finding()]).some((e) => e.includes("duplicate")));
});

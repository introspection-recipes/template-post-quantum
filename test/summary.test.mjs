import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { summarize } from "../skills/pq-fix/summary.mjs";
import { area, finding } from "./helpers.mjs";

function outDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-summary-"));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}

const run = { repository: "acme/api", commit: "a".repeat(40), mode: "interactive", run_status: "complete" };

test("counts by band and reports each area's decision and outcome", () => {
  const findings = [
    finding(),
    finding({ id: "F-002", band: "medium", verdict: "unverified", check: "Read the proxy config" }),
    finding({ id: "F-003", status: "post_quantum", band: "info", threat: "none" }),
  ];
  const dir = outDir({
    "run.json": run,
    "findings.json": findings,
    "areas.json": [area({ findings: ["F-002", "F-001"] })],
    "decisions.json": { A1: { decision: "approved", outcome: "pr_open", pull_request: "https://github.com/acme/api/pull/7", verifier: "pass" } },
  });
  const summary = summarize(dir);
  assert.deepEqual(summary.counts, { high: 0, medium: 1, low: 1, info: 1, unverified: 1 });
  assert.equal(summary.round, 1);
  assert.deepEqual(summary.held, { P0: 0, P1: 0, P2: 0 });
  assert.deepEqual(summary.areas, [
    { id: "A1", title: area().title, band: "medium", kind: "pull_request", findings: 2, decision: "approved", outcome: "pr_open", pull_request: "https://github.com/acme/api/pull/7", verifier: "pass" },
  ]);
  assert.ok(!JSON.stringify(summary).includes("src/auth"));
});

test("an undecided area is pending, and an incomplete run carries its reason", () => {
  const dir = outDir({
    "run.json": { ...run, run_status: "incomplete", reason: "dependency registry unreachable" },
    "findings.json": [finding()],
    "areas.json": [area()],
  });
  const summary = summarize(dir);
  assert.equal(summary.areas[0].decision, "pending");
  assert.equal(summary.reason, "dependency registry unreachable");
});

test("refuses an unknown decision or outcome", () => {
  const dir = outDir({ "run.json": run, "findings.json": [finding()], "areas.json": [area()], "decisions.json": { A1: { decision: "merged" } } });
  assert.throws(() => summarize(dir), /decision: merged/);
});

test("summarizes a run that stopped before its scan", () => {
  const dir = outDir({
    "run.json": { repository: null, commit: null, mode: "interactive", run_status: "incomplete", reason: "not_now" },
  });
  const summary = summarize(dir);
  assert.equal(summary.run_status, "incomplete");
  assert.equal(summary.reason, "not_now");
  assert.deepEqual(summary.counts, { high: 0, medium: 0, low: 0, info: 0, unverified: 0 });
  assert.deepEqual(summary.areas, []);
});

test("a complete run needs its findings", () => {
  assert.throws(() => summarize(outDir({ "run.json": run })), /findings\.json/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { summarize } from "../skills/pq-fix/summary.mjs";
import { area, finding } from "./helpers.mjs";

function outDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-summary-"));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof value === "string" ? value : JSON.stringify(value));
  }
  return dir;
}

const run = { repository: "acme/api", commit: "a".repeat(40), mode: "interactive", run_status: "complete" };

test("counts by band and reports each area as the records say", () => {
  const dir = outDir({
    "run.json": run,
    "findings.json": [finding(), finding({ id: "F-002", band: "medium", verdict: "unverified" }), finding({ id: "F-003", band: "info" })],
    "areas.json": [area({ findings: ["F-002", "F-001"] }), area({ id: "A2", findings: [], kind: "wait" })],
    "decisions.json": {
      independent_review: true,
      A1: { decision: "approved", outcome: "pr_open", pull_request: "https://github.com/acme/api/pull/7", verifier: "pass", ci: "pass", preexisting_failures: ["docs-links"] },
    },
    "verification/A1.json": { verdict: "fail", problems: [{ severity: "blocking" }] },
    "verification/A1.2.json": { verdict: "pass", problems: [{ severity: "minor" }] },
  });
  const summary = summarize(dir);
  assert.deepEqual(summary.counts, { high: 0, medium: 1, low: 1, info: 1, unverified: 1 });
  assert.equal(summary.independent_review, true);
  assert.deepEqual(summary.areas[0], {
    id: "A1", title: area().title, band: "medium", kind: "pull_request", findings: 2,
    decision: "approved", outcome: "pr_open", pull_request: "https://github.com/acme/api/pull/7", verifier: "pass",
    reviews: 2, problems: { blocking: 0, minor: 1 }, ci: "pass", reason: null, preexisting_failures: ["docs-links"],
  });
  assert.deepEqual([summary.areas[1].decision, summary.areas[1].outcome, summary.areas[1].reviews], ["pending", null, 0]);
});

test("a run that stopped early, with only run.json, still has a result with its reason", () => {
  const summary = summarize(outDir({ "run.json": { ...run, commit: null, run_status: "incomplete", reason: "not_now" } }));
  assert.deepEqual([summary.run_status, summary.reason, summary.areas.length], ["incomplete", "not_now", 0]);
});

test("a pull request marked ready after the person declined a review reads as skipped", () => {
  const summary = summarize(outDir({ "run.json": run, "areas.json": [area()], "decisions.json": { independent_review: false, A1: { outcome: "pr_open", ci: "pass" } } }));
  assert.equal(summary.areas[0].verifier, "skipped");
});

test("an unreadable record is reported as missing rather than stopping the summary", () => {
  const summary = summarize(outDir({ "run.json": run, "areas.json": [area()], "decisions.json": "{ not json" }));
  assert.deepEqual([summary.areas[0].decision, summary.areas[0].outcome], ["pending", null]);
});

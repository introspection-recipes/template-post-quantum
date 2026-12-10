#!/usr/bin/env node
// Writes summary.json, the result another agent reads, from the records the
// lead's tools kept in the output directory. Titles and counts only: no
// places, no evidence. It reports what the records say and refuses nothing,
// so a run that stopped early still has a result.
//
// Usage: summary.mjs <out-dir>   (reads run.json; findings.json, areas.json,
//                                 decisions.json and verification/ when
//                                 present)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function read(outDir, name, fallback) {
  const file = path.join(outDir, name);
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

const ORDER = { high: 0, medium: 1, low: 2, info: 3 };

// How many reviews replied, and the blocking and minor problems the last one
// left, from the replies record_review kept.
function reviewsOf(outDir, id) {
  const replies = [`${id}.json`, `${id}.2.json`].map((n) => read(outDir, path.join("verification", n), null)).filter(Boolean);
  const last = replies.at(-1);
  if (!last) return { reviews: 0, problems: null };
  const problems = { blocking: 0, minor: 0 };
  for (const p of Array.isArray(last.problems) ? last.problems : []) problems[p?.severity === "blocking" ? "blocking" : "minor"] += 1;
  return { reviews: replies.length, problems };
}

export function summarize(outDir) {
  const run = read(outDir, "run.json", {});
  const findings = read(outDir, "findings.json", []);
  const areas = read(outDir, "areas.json", []);
  const decisions = read(outDir, "decisions.json", {});

  const counts = { high: 0, medium: 0, low: 0, info: 0, unverified: 0 };
  for (const f of findings) {
    if (Object.hasOwn(counts, f.band)) counts[f.band] += 1;
    if (f.verdict === "unverified") counts.unverified += 1;
  }
  const bandOf = new Map(findings.map((f) => [f.id, f.band]));

  const summary = {
    schema: "pq-summary/1",
    repository: run.repository ?? null,
    commit: run.commit ?? null,
    mode: run.mode ?? null,
    run_status: run.run_status ?? "incomplete",
    counts,
    independent_review: decisions.independent_review ?? null,
    areas: areas.map((a) => {
      const d = decisions[a.id] ?? {};
      const band = (a.findings ?? []).map((id) => bandOf.get(id)).sort((x, y) => (ORDER[x] ?? 9) - (ORDER[y] ?? 9))[0] ?? null;
      return {
        id: a.id,
        title: a.title,
        band,
        kind: a.kind,
        findings: (a.findings ?? []).length,
        decision: d.decision ?? "pending",
        outcome: d.outcome ?? null,
        pull_request: d.pull_request ?? null,
        verifier: d.verifier ?? (d.outcome === "pr_open" && decisions.independent_review === false ? "skipped" : null),
        ...reviewsOf(outDir, a.id),
        ci: d.ci ?? null,
        reason: d.reason ?? null,
        preexisting_failures: d.preexisting_failures ?? [],
      };
    }),
  };
  if (summary.run_status !== "complete") summary.reason = run.reason ?? null;
  return summary;
}

function main(argv) {
  if (!argv[0]) {
    process.stderr.write("usage: summary.mjs <out-dir>\n");
    return 2;
  }
  const summary = summarize(argv[0]);
  fs.writeFileSync(path.join(argv[0], "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(summary.counts)}; ${summary.areas.length} areas\n`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

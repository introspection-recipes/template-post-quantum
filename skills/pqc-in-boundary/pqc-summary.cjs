#!/usr/bin/env node
// Writes summary.json from a validated post-quantum audit output directory.
// Usage: pqc-summary.cjs <output-dir> [--out <file>]
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BAND_ORDER = { high: 0, medium: 1, low: 2, informational: 3 };
const CONFIDENTIALITY = new Set(['key_exchange', 'public_key_encryption', 'encryption_at_rest']);
const WORK_ITEM_STATUSES = new Set(['proposed', 'not_needed', 'pr_open', 'blocked', 'human_task']);

function readJson(file, fallback) {
  if (!fs.existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing ${file}`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function band(record) {
  return record.verdict === 'confirmed' ? record.severity?.level : record.provisional_band;
}

// WORKLIST.md's rank rules. An unverified entry sits below the confirmed
// entries of its band, so verdict comes before the in-band tie-breaks.
function rankKey(record) {
  return [
    BAND_ORDER[band(record)] ?? 9,
    record.verdict === 'confirmed' ? 0 : 1,
    record.on_by_default === false ? 1 : 0,
    CONFIDENTIALITY.has(record.asset?.function) ? 0 : 1,
  ];
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function summarize(outDir) {
  const metadata = readJson(path.join(outDir, 'run-metadata.json'));
  const findings = readJson(path.join(outDir, 'findings.json'));
  const workItems = readJson(path.join(outDir, 'work-items.json'), []);

  const counts = { high: 0, medium: 0, low: 0, informational: 0, needs_validation: 0 };
  for (const record of findings) {
    if (record.verdict === 'confirmed' && record.severity?.level in counts) counts[record.severity.level] += 1;
    if (record.verdict === 'needs_validation') counts.needs_validation += 1;
  }

  const workItemFor = new Map();
  for (const item of workItems) {
    if (!WORK_ITEM_STATUSES.has(item.status)) throw new Error(`work item ${item.id}: unknown status ${item.status}`);
    for (const fingerprint of item.records ?? []) workItemFor.set(fingerprint, item);
  }

  const top = findings
    .filter((r) => r.verdict !== 'rejected' && band(r) && band(r) !== 'informational')
    .sort((a, b) => compareKeys(rankKey(a), rankKey(b)))
    .slice(0, 10)
    .map((r) => ({
      fingerprint: r.fingerprint,
      band: band(r),
      verdict: r.verdict,
      title: r.title,
      function: r.asset?.function ?? null,
      evidence_level: r.evidence_level ?? null,
      work_item: workItemFor.get(r.fingerprint)?.id ?? null,
    }));

  const summary = {
    schema: 'pqc-summary/1',
    repository: metadata.repository ?? metadata.scope?.repositories?.[0] ?? null,
    commit: metadata.commit ?? null,
    run_status: metadata.run_status === 'complete' || metadata.run_status === 'completed' ? 'complete' : metadata.run_status,
    path: metadata.path ?? null,
    verification: metadata.verification ?? null,
    live_observation: Boolean(metadata.live_observation?.enabled),
    counts,
    top,
    work_items: workItems.map((item) => ({
      id: item.id,
      delivery: item.delivery ?? null,
      status: item.status,
      pull_request: item.pull_request ?? null,
      verifier: item.verifier ?? null,
    })),
    outputs: fs.readdirSync(outDir).filter((name) => /\.(md|json)$/.test(name) && name !== 'summary.json').sort(),
  };
  if (summary.run_status !== 'complete' && metadata.reason) summary.reason = metadata.reason;
  return summary;
}

function main(argv) {
  const outDir = argv[0];
  if (!outDir) {
    process.stderr.write('usage: pqc-summary.cjs <output-dir> [--out <file>]\n');
    return 2;
  }
  const outIndex = argv.indexOf('--out');
  const outFile = outIndex >= 0 ? argv[outIndex + 1] : path.join(outDir, 'summary.json');
  const summary = summarize(outDir);
  fs.writeFileSync(outFile, `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(`${outFile}: ${JSON.stringify(summary.counts)}\n`);
  return 0;
}

module.exports = { summarize };

if (require.main === module) process.exitCode = main(process.argv.slice(2));

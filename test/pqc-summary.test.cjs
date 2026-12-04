'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { summarize } = require('../skills/pqc-in-boundary/pqc-summary.cjs');

const SAMPLE = path.join(__dirname, 'fixtures', 'sample-output');

function withWorkItems(items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-summary-'));
  for (const name of ['findings.json', 'run-metadata.json']) fs.copyFileSync(path.join(SAMPLE, name), path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'work-items.json'), JSON.stringify(items));
  return dir;
}

test('counts confirmed records by band and needs_validation separately', () => {
  const summary = summarize(SAMPLE);
  assert.deepEqual(summary.counts, { high: 2, medium: 2, low: 1, informational: 0, needs_validation: 3 });
  assert.equal(summary.run_status, 'complete');
  assert.equal(summary.schema, 'pqc-summary/1');
});

test('ranks high confidentiality first and confirmed before unconfirmed in a band', () => {
  const { top } = summarize(SAMPLE);
  assert.equal(top[0].band, 'high');
  assert.ok(['key_exchange', 'public_key_encryption'].includes(top[0].function));
  const medium = top.filter((r) => r.band === 'medium');
  const firstUnconfirmed = medium.findIndex((r) => r.verdict !== 'confirmed');
  assert.ok(medium.slice(firstUnconfirmed).every((r) => r.verdict !== 'confirmed'));
  assert.ok(top.every((r) => !('description' in r) && !('evidence' in r)));
});

test('links records to work items and refuses an unknown status', () => {
  const findings = JSON.parse(fs.readFileSync(path.join(SAMPLE, 'findings.json'), 'utf8'));
  const high = findings.find((r) => r.severity?.level === 'high');
  const dir = withWorkItems([{ id: 'WI-001', records: [high.fingerprint], delivery: 'pull_request', status: 'pr_open', verifier: 'pass' }]);
  const summary = summarize(dir);
  assert.equal(summary.top.find((r) => r.fingerprint === high.fingerprint).work_item, 'WI-001');
  assert.equal(summary.work_items[0].verifier, 'pass');

  const bad = withWorkItems([{ id: 'WI-002', records: [], status: 'merged' }]);
  assert.throws(() => summarize(bad), /unknown status merged/);
});

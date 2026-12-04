import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MAX_AREAS, validateAreas, writeCards } from "../skills/pq-review/cards.mjs";
import { area, finding } from "./helpers.mjs";

function outDir(findings, areas) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-cards-"));
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(findings));
  fs.writeFileSync(path.join(dir, "areas.json"), JSON.stringify(areas));
  return dir;
}

test("writes one card per area with the outcome, the places and what approval does", () => {
  const dir = outDir([finding()], [area()]);
  const { errors, cards } = writeCards(dir);
  assert.deepEqual(errors, []);
  assert.equal(cards.length, 1);
  assert.match(cards[0].label, /^A1 · low: Tokens can't be forged/);
  const card = fs.readFileSync(cards[0].path, "utf8");
  assert.match(card, /^# Tokens can't be forged once RSA falls$/m);
  assert.match(card, /`src\/auth\/tokens\.ts:4`/);
  assert.match(card, /pull request on `pq\/a1`/);
  assert.match(card, /Nothing is merged/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "cards", "index.json"), "utf8")), cards);
});

test("allows at most eight areas", () => {
  const findings = Array.from({ length: 9 }, (_, i) => finding({ id: `F-00${i + 1}` }));
  const areas = findings.map((f, i) => area({ id: `A${i + 1}`, findings: [f.id] }));
  const errors = validateAreas(areas, findings);
  assert.ok(errors.some((e) => e.includes(`at most ${MAX_AREAS}`)));
});

test("refuses a finding in two areas, an unknown finding, an info finding, and bad order", () => {
  const low = finding();
  const high = finding({ id: "F-002", band: "high", role: "key_exchange", threat: "harvest_now_decrypt_later" });
  const info = finding({ id: "F-003", status: "hybrid", band: "info", threat: "none" });
  const errors = validateAreas(
    [area({ findings: ["F-001", "F-009"] }), area({ id: "A2", findings: ["F-001", "F-002", "F-003"] })],
    [low, high, info],
  );
  assert.ok(errors.some((e) => e.includes("F-009 is not in findings.json")));
  assert.ok(errors.some((e) => e.includes("F-001 is already in A1")));
  assert.ok(errors.some((e) => e.includes("F-003 is already hybrid")));
  assert.ok(errors.some((e) => e.includes("ordered by their highest band")));
});

test("writes no cards when the areas do not validate", () => {
  const dir = outDir([finding()], [area({ kind: "merge" })]);
  const { errors, cards } = writeCards(dir);
  assert.ok(errors.length > 0);
  assert.equal(cards.length, 0);
  assert.ok(!fs.existsSync(path.join(dir, "cards")));
});

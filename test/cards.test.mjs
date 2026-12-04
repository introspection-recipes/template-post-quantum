import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MAX_AREAS, held, validateAreas, writeCards } from "../skills/pq-review/cards.mjs";
import { area, finding } from "./helpers.mjs";

function outDir(findings, areas) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-cards-"));
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(findings));
  fs.writeFileSync(path.join(dir, "areas.json"), JSON.stringify(areas));
  return dir;
}

test("writes one card per area with the outcome, the places and what approval does", () => {
  const dir = outDir([finding({ band: "medium" })], [area()]);
  const { errors, cards } = writeCards(dir);
  assert.deepEqual(errors, []);
  assert.equal(cards.length, 1);
  assert.match(cards[0].label, /^A1 · P1: Tokens can't be forged/);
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

const high = (id) => finding({ id, band: "high", role: "key_exchange", threat: "harvest_now_decrypt_later" });

test("the first round offers P0 and P1 only; a later round may offer P2", () => {
  const p2 = finding();
  assert.ok(validateAreas([area()], [p2]).some((e) => e.includes("P2; the first round offers P0 and P1 only")));
  assert.deepEqual(validateAreas([area({ id: "A9" })], [p2], { round: 2, earlier: [area({ findings: ["F-007"] })] }), []);
});

test("a later round never offers a finding again, or one resolved since, and continues the numbering", () => {
  const findings = [finding(), finding({ id: "F-002" }), finding({ id: "F-003", resolved: true })];
  const earlier = [area({ id: "A1", findings: ["F-001"] })];
  const errors = validateAreas([area({ id: "A1", findings: ["F-001", "F-003"] })], findings, { round: 2, earlier });
  assert.ok(errors.some((e) => e.includes("F-001 was offered in an earlier round, in A1")));
  assert.ok(errors.some((e) => e.includes("F-003 is resolved")));
  assert.ok(errors.some((e) => e.includes("continue the numbering")));
  assert.deepEqual(validateAreas([area({ id: "A2", findings: ["F-002"] })], findings, { round: 2, earlier }), []);
});

test("held lists what a later round can still offer, by priority", () => {
  const dir = outDir(
    [
      finding({ band: "medium" }),
      high("F-002"),
      finding({ id: "F-003" }),
      finding({ id: "F-004", resolved: true }),
      finding({ id: "F-005", status: "hybrid", band: "info", threat: "none" }),
    ],
    [area({ findings: ["F-002"] })],
  );
  fs.mkdirSync(path.join(dir, "rounds", "1"), { recursive: true });
  fs.writeFileSync(path.join(dir, "rounds", "1", "areas.json"), JSON.stringify([area({ id: "A1", findings: ["F-001"] })]));
  assert.deepEqual(held(dir), { P0: [], P1: [], P2: ["F-003"] });
});

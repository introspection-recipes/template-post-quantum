import assert from "node:assert/strict";
import { test } from "node:test";

import { areaOfCard, createGate, reviewsFromText } from "../extensions/lib/gate.mjs";
import { isLead } from "../extensions/lib/session.mjs";

const CHECKOUT = "/home/u/src/app";
const OUT = `${CHECKOUT}/.pq`;
const WT = `${OUT}/worktrees/a1`;
const place = () => ({ checkout: CHECKOUT, out: OUT });
const lead = () => createGate({ lead: true, place });
const bash = (gate, command, cwd = CHECKOUT) => gate.check("bash", { command }, cwd);
const card = (id) => `.pq/cards/01-${id}-some-outcome.md`;

test("a card's file name gives its area", () => {
  assert.equal(areaOfCard(card("a1")), "a1");
  assert.equal(areaOfCard(`${OUT}/cards/12-A3-tokens.md`), "a3");
  assert.equal(areaOfCard(`${OUT}/THREATS.md`), null);
});

test("nothing reaches the Git host from bash, however it is written, and each refusal names the tool", () => {
  const gate = lead();
  for (const command of [
    "git push -u origin pq/a1",
    `cd ${WT} && git push`,
    "git -C x push origin HEAD:main",
    "bash -c 'git push origin pq/a1'",
    "gh pr create --draft --head pq/a1 --title x --body-file b.md",
    "gh pr ready pq/a1",
    "gh pr edit 3 --body x",
    "gh api repos/o/r/pulls -X POST -f title=x",
    "gh release create v1",
  ]) {
    assert.match(bash(gate, command), /publish_area|Merging/, command);
  }
  assert.match(bash(gate, "gh pr merge 3"), /Merging is the person's/);
});

test("reading git and the Git host is free, in any spelling", () => {
  const gate = lead();
  for (const command of [
    "git status && git log --oneline -5 && git diff main...HEAD",
    "git -C /anywhere show HEAD:README.md",
    "gh pr list --state open --json number,title,headRefName,files",
    "gh pr view pq/a1 --json url && gh pr checks 12",
    "gh run view 123 --log-failed",
    "gh api repos/o/r/pulls",
    "grep -rn 'git push' docs/",
    "git config --get user.email",
    "git stash list",
  ]) {
    assert.equal(bash(gate, command), null, command);
  }
});

test("the person's checkout changes only in a worktree under the output folder", () => {
  const gate = lead();
  assert.match(bash(gate, "git commit -am x"), /would change the person's checkout.*prepare_area/);
  assert.match(bash(gate, "git checkout -- src/x.ts"), /person's checkout/);
  assert.match(bash(gate, `cd ${WT} && cd ../.. && cd .. && git reset --hard`), /person's checkout/);
  assert.equal(bash(gate, `cd ${WT} && git commit -am x`), null);
  assert.equal(bash(gate, `git -C ${WT} add -A`), null);
  assert.equal(bash(gate, "git commit -am x", WT), null);
  assert.equal(bash(gate, "cd .pq/worktrees/a1 && git restore src/x.ts"), null);
  // Before run.json names the checkout there is nothing to protect yet.
  assert.equal(createGate({ lead: true }).check("bash", { command: "git add -A" }, CHECKOUT), null);
});

test("what a worktree shares with the checkout is the person's", () => {
  const gate = lead();
  assert.match(bash(gate, `cd ${WT} && git stash`), /stash is shared/);
  assert.match(bash(gate, `cd ${WT} && git config user.email a@b`), /configuration is shared.*publish_area/);
  assert.match(bash(gate, "git remote add x y"), /remotes are the person's/);
  assert.match(bash(gate, "git branch -D main"), /prepare_area/);
  assert.match(bash(gate, "git tag -d v1"), /prepare_area/);
});

test("the lead's write and edit stay out of the person's checkout, but not the output folder or its worktrees", () => {
  const gate = lead();
  const write = (p, cwd = CHECKOUT) => gate.check("write", { path: p }, cwd);
  assert.match(write("src/auth/tokens.ts"), /person's checkout, which stays as it is/);
  assert.match(gate.check("edit", { path: `${CHECKOUT}/package.json` }, "/"), /person's checkout/);
  assert.match(write("../app/src/x.ts", `${CHECKOUT}/src`), /person's checkout/);
  assert.equal(write(`${WT}/src/auth/tokens.ts`), null);
  assert.equal(write(".pq/findings.json"), null);
  assert.equal(write("src/x.ts", WT), null);
  assert.equal(write(`${CHECKOUT}/.git/info/exclude`), null);
  assert.equal(write("/tmp/notes.md"), null);
  const platform = createGate({ lead: true, place: () => ({ checkout: "/workspace/repos/app", out: "/workspace/outputs/pq" }) });
  assert.match(platform.check("edit", { path: "/workspace/repos/app/x.ts" }, "/workspace"), /person's checkout/);
  assert.equal(platform.check("edit", { path: "/workspace/outputs/pq/worktrees/a1/x.ts" }, "/workspace"), null);
});

test("a subagent reads and reports: no git, no gh, no file changes, the built-in reviewer included", () => {
  for (const agent of ["pqc-reader", "reviewer"]) {
    const gate = createGate({ lead: isLead({ agent: { name: agent }, session: { role: "subagent" } }), place });
    assert.match(bash(gate, "git status"), /A subagent reads and reports/);
    assert.match(bash(gate, "gh pr view pq/a1"), /A subagent reads and reports/);
    assert.match(gate.check("write", { path: `${WT}/x` }, WT), /A subagent changes no file/);
    assert.equal(bash(gate, "grep -rn RS256 src"), null);
  }
});

test("approvals and each card's last answer come from every review answer, oldest first", () => {
  const gate = lead();
  gate.replaceReviews([
    `Reviewed 3 files: 2 approved.\n${card("a1")}: approved\n${card("a2")}: approved\n${card("a3")}: not reviewed (not opened)`,
    `${card("a2")}: changes requested — "keep RSA until June"`,
  ]);
  assert.deepEqual([...gate.approved].sort(), ["a1"]);
  assert.deepEqual(Object.fromEntries(gate.decisions), { a1: "approved", a2: "changes_requested", a3: "not_reviewed" });
  assert.deepEqual(reviewsFromText(`${card("a1")}: approved — "use the switch"`), [{ path: card("a1"), decision: "approved" }]);
});

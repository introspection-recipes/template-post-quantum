import assert from "node:assert/strict";
import { test } from "node:test";

import { areaOfCard, createGate, reviewsFromText } from "../extensions/lib/gate.mjs";

const OUT = "/home/u/.introspection/post-quantum/app/20261204T060537Z";
const CHECKOUT = "/home/u/src/app";

function lead(approvedCards = []) {
  const gate = createGate({ lead: true });
  gate.recordReview({ reviews: approvedCards.map((path) => ({ path, decision: "approved" })) });
  return gate;
}
const bash = (gate, command, cwd = CHECKOUT) => gate.check("bash", { command }, cwd);
const card = (id) => `${OUT}/cards/01-${id}-some-outcome.md`;

test("a card's file name gives its area", () => {
  assert.equal(areaOfCard(card("a1")), "a1");
  assert.equal(areaOfCard(`${OUT}/cards/12-A3-tokens.md`), "a3");
  assert.equal(areaOfCard(`${OUT}/THREATS.md`), null);
});

test("a subagent cannot commit, push, use gh, or write outside its verification file", () => {
  const gate = createGate({ lead: false });
  assert.match(bash(gate, `cd ${OUT}/worktrees/verify-a1 && git commit -m x`), /Only the lead commits/);
  assert.match(bash(gate, "git push -u origin pq/a1"), /Only the lead pushes/);
  assert.match(bash(gate, "gh pr create --title x"), /Only the lead uses gh/);
  assert.match(bash(gate, "gh pr list"), /Only the lead uses gh/);
  assert.match(gate.check("write", { path: `${OUT}/findings.json` }), /only its own file/);
  assert.equal(gate.check("write", { path: `${OUT}/verification/a1.json` }), null);
  assert.equal(gate.check("read", { path: `${CHECKOUT}/src/auth.ts` }), null);
});

test("a subagent may check a commit out in a worktree and run the repository's checks", () => {
  const gate = createGate({ lead: false });
  assert.equal(bash(gate, `git worktree add ${OUT}/worktrees/verify-a1 abc123`), null);
  assert.equal(bash(gate, `cd ${OUT}/worktrees/verify-a1 && git checkout abc123 && npm test`), null);
  assert.equal(bash(gate, "git log --oneline -5 && git diff HEAD~1 --stat"), null);
});

test("a report-only run publishes nothing: no approval was ever recorded", () => {
  const gate = lead();
  assert.match(bash(gate, "git push -u origin pq/a1"), /no recorded approval/);
  assert.match(bash(gate, "gh pr create --head pq/a1 --title x"), /No area has a recorded approval/);
  assert.match(bash(gate, "gh issue create --title x"), /No area has a recorded approval/);
});

test("the lead publishes an approved area and no other", () => {
  const gate = lead([card("a1")]);
  assert.equal(bash(gate, `cd ${OUT}/worktrees/a1 && git commit -m x && git push -u origin pq/a1`), null);
  assert.equal(bash(gate, "gh pr create --head pq/a1 --title x --body-file b.md"), null);
  assert.match(bash(gate, "git push -u origin pq/a2"), /Area A2 has no recorded approval/);
  assert.match(bash(gate, "gh pr create --head pq/a2 --title x"), /Area A2 has no recorded approval/);
});

test("a later request for changes withdraws an approval", () => {
  const gate = lead([card("a1")]);
  gate.recordReview({ reviews: [{ path: card("a1"), decision: "changes_requested" }] });
  assert.match(bash(gate, "git push origin pq/a1"), /no recorded approval/);
});

test("a push must name its pq branch, and never the default branch or a plain force", () => {
  const gate = lead([card("a1")]);
  assert.match(bash(gate, "git push"), /Name the branch/);
  assert.match(bash(gate, "git push origin main"), /default branch/);
  assert.match(bash(gate, "git push origin pq/a1:main"), /default branch/);
  assert.match(bash(gate, "git push --force origin pq/a1"), /forced push/);
  assert.equal(bash(gate, "git push --force-with-lease origin pq/a1"), null);
});

test("nobody merges, and gh writes nothing but pull requests", () => {
  const gate = lead([card("a1")]);
  assert.match(bash(gate, "gh pr merge 12 --squash"), /Nothing is merged/);
  assert.match(bash(gate, "gh release create v1"), /refused/);
  assert.match(bash(gate, "gh api repos/o/r/pulls -X POST -f title=x"), /gh api is refused/);
  assert.equal(bash(gate, "gh api repos/o/r/pulls"), null);
  assert.equal(bash(gate, "gh pr list --state open && gh pr view 12 --json title"), null);
});

test("a checkout is changed only in a worktree under the output folder", () => {
  const gate = lead([card("a1")]);
  for (const command of [
    "git stash",
    "git checkout -b pq/a1",
    "git reset --hard origin/main",
    "git clean -fd",
    "git checkout -- .",
    `cd ${CHECKOUT} && git commit -am x`,
    `git -C ${CHECKOUT} switch main`,
    "git branch -D pq/a1",
  ]) {
    assert.match(bash(gate, command), /never in the person's checkout/, command);
  }
  assert.equal(bash(gate, `git worktree add -b pq/a1 ${OUT}/worktrees/a1 origin/main`), null);
  assert.equal(bash(gate, `cd "${OUT}/worktrees/a1" && git add -A && git commit -m x`), null);
  assert.equal(bash(gate, `git -C ${OUT}/worktrees/a1 reset --hard HEAD~1`), null);
  assert.equal(bash(gate, 'cd "$OUT/worktrees/a1" && git checkout -b pq/a1'), null);
  assert.equal(bash(gate, "git status --short && git rev-parse HEAD && git fetch origin"), null);
});

test("a deployer can vouch for a calling agent's approvals", () => {
  const gate = createGate({ lead: true, trustTaskApprovals: true });
  assert.equal(bash(gate, "git push -u origin pq/a3"), null);
  assert.equal(bash(gate, "gh pr create --head pq/a3 --title x"), null);
  assert.match(bash(gate, "gh pr merge 3"), /Nothing is merged/);
  assert.match(bash(gate, "git push origin main"), /default branch/);
});

const ANSWER = [
  "Answer: Reviewed 3 files: 2 approved, 1 with changes requested, 0 not reviewed.",
  "outputs/pq/cards/01-a1-web-front-ends.md: approved",
  "outputs/pq/cards/02-a2-database.md: changes requested — \"keep P-256 first until June\"",
  "outputs/pq/cards/03-a3-ssh.md: approved (not opened)",
].join("\n");

test("a review answer is read from its text, as a paused task's resume delivers it", () => {
  assert.deepEqual(reviewsFromText(ANSWER), [
    { path: "outputs/pq/cards/01-a1-web-front-ends.md", decision: "approved" },
    { path: "outputs/pq/cards/02-a2-database.md", decision: "changes_requested" },
    { path: "outputs/pq/cards/03-a3-ssh.md", decision: "approved" },
  ]);
  assert.deepEqual(reviewsFromText("Awaiting user response."), []);
});

test("approvals are rebuilt from every review answer in the session", () => {
  const gate = createGate({ lead: true });
  gate.replaceReviews(["Awaiting user response."]);
  assert.match(bash(gate, "git push -u origin pq/a1"), /no recorded approval/);
  gate.replaceReviews([ANSWER]);
  assert.equal(bash(gate, "git push -u origin pq/a1"), null);
  assert.equal(bash(gate, "git push -u origin pq/a3"), null);
  assert.match(bash(gate, "git push -u origin pq/a2"), /Area A2 has no recorded approval/);
  const second = "Answer: Reviewed 2 files: 1 approved, 0 with changes requested, 1 not reviewed.\nc/02-a2-database.md: approved\nc/01-a1-web-front-ends.md: not reviewed";
  gate.replaceReviews([ANSWER, second]);
  assert.equal(bash(gate, "git push -u origin pq/a2"), null);
  assert.equal(bash(gate, "git push -u origin pq/a1"), null, "a card left unreviewed keeps its approval");
});

test("a relative cd and a variable the command sets are followed to the worktree", () => {
  const gate = lead([card("a1")]);
  assert.equal(bash(gate, `cd ${OUT}/worktrees && (cd a1 && git add -A && git commit -qm x)`), null);
  assert.equal(bash(gate, `W=${OUT}/worktrees; git -C $W/a1 add -A && git -C $W/a1 commit -qm x`), null);
  assert.match(bash(gate, `cd ${CHECKOUT} && (cd src && git add -A)`), /never in the person's checkout/);
  assert.match(bash(gate, `W=${CHECKOUT}; git -C $W reset --hard`), /never in the person's checkout/);
});

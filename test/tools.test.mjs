import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { COMMITTER, compareScans, createTools } from "../extensions/lib/tools.mjs";
import { summarize } from "../skills/pq-fix/summary.mjs";
import { area, finding } from "./helpers.mjs";

// A checkout with a local bare remote, and a `gh` that records its calls and
// answers as a Git host would.
function setup({ checks = [], runs = [], remotes = ["origin"] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pq-tools-"));
  const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git(["init", "-q", "--bare", "remote.git"], root);
  const checkout = path.join(root, "app");
  git(["init", "-q", "-b", "main", checkout], root);
  fs.mkdirSync(path.join(checkout, "src"));
  fs.writeFileSync(path.join(checkout, "src", "tokens.ts"), "sign(payload, key, { algorithm: 'RS256' })\n");
  git(["-C", checkout, "add", "-A"], root);
  git(["-C", checkout, "-c", "user.name=t", "-c", "user.email=t@e", "commit", "-q", "-m", "base"], root);
  for (const name of remotes) git(["-C", checkout, "remote", "add", name, path.join(root, "remote.git")], root);
  git(["-C", checkout, "config", "user.name", "t"], root);
  git(["-C", checkout, "config", "user.email", "t@e"], root);
  const commit = git(["-C", checkout, "rev-parse", "HEAD"], root).trim();
  const out = path.join(checkout, ".pq");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "run.json"), JSON.stringify({ repository: "acme/app", checkout, commit, mode: "interactive", run_status: "in_progress" }));
  fs.writeFileSync(path.join(out, "findings.json"), JSON.stringify([finding({ places: [{ path: "src/tokens.ts", line: 1 }] })]));
  fs.writeFileSync(path.join(out, "areas.json"), JSON.stringify([area()]));
  const calls = [];
  const prs = new Map();
  const state = { checks, runs, ready: [] };
  const gh = (args, cwd) => {
    calls.push(args.join(" "));
    const [group, action, branch] = args;
    if (group === "repo") return "main\n";
    if (group === "run") return JSON.stringify(args.includes("--event") ? [] : state.runs);
    if (action === "view") {
      if (!prs.has(branch)) throw new Error("no pull requests found");
      return args.includes(".headRefOid") ? `${git(["rev-parse", branch], cwd).trim()}\n` : `${prs.get(branch)}\n`;
    }
    if (action === "create") {
      const head = args[args.indexOf("--head") + 1];
      prs.set(head, `https://github.com/acme/app/pull/${prs.size + 1}`);
      return `${prs.get(head)}\n`;
    }
    if (action === "checks") {
      if (state.checks.length === 0) throw Object.assign(new Error("no checks reported on the 'pq/a1' branch"), { stdout: "", stderr: "no checks reported" });
      return JSON.stringify(state.checks);
    }
    if (action === "ready") state.ready.push(branch);
    return "";
  };
  const run = async (command, args, cwd) => (command === "gh" ? gh(args, cwd) : git(args, cwd));
  const approved = new Set(["a1"]);
  let clock = 0;
  const tools = createTools({ out, run, approved: () => approved, sleep: async (ms) => { clock += ms; }, now: () => clock });
  const decisions = () => JSON.parse(fs.readFileSync(path.join(out, "decisions.json"), "utf8"));
  return { root, checkout, out, calls, tools, git, approved, state, decisions };
}

const fields = (over = {}) => ({
  title: "feat(auth): accept ML-DSA-65 tokens beside RS256",
  summary: ["**Verifiers accept ML-DSA-65 tokens beside RS256.**"],
  changes: ["`src/tokens.ts` reads the accepted algorithms from `JWT_ACCEPTED_ALGORITHMS`."],
  switch: "`JWT_ACCEPTED_ALGORITHMS`, default `RS256`.",
  deploy: ["Deploy every verifier with both accepted, then switch the issuer."],
  checks: ["`npm test` on the base and the head: both pass."],
  rollback: "Set `JWT_ACCEPTED_ALGORITHMS=RS256`.",
  you_do: ["Generate the ML-DSA-65 signing key."],
  removing_classical_path: "Once no RS256 token is younger than the longest lifetime, delete the `PQ-TRANSITION(A1)` places.",
  ...over,
});

const passing = (over = {}) => ({ summary: "s", verdict: "pass", commit: "x", checks: [], problems: [], not_verified: [], area: "A1", ...over });

async function published(s) {
  const { worktree } = await s.tools.prepareArea("A1");
  fs.writeFileSync(path.join(worktree, "src", "tokens.ts"), "sign(payload, key, { algorithm: signingAlgorithm() })\n");
  await s.tools.publishArea("a1", { message: "feat(auth): accept ML-DSA-65 tokens", fields: fields() });
  return worktree;
}

test("prepare_area makes the base and branch worktrees under the output folder, again and again", async () => {
  const s = setup();
  const made = await s.tools.prepareArea("A1");
  assert.equal(made.worktree, path.join(s.out, "worktrees", "a1"));
  assert.equal(made.base, path.join(s.out, "worktrees", "a1-base"));
  assert.equal(s.git(["rev-parse", "--abbrev-ref", "HEAD"], made.worktree).trim(), "pq/a1");
  assert.equal(s.git(["rev-parse", "--abbrev-ref", "HEAD"], made.base).trim(), "HEAD");
  assert.deepEqual(await s.tools.prepareArea("a1"), made);
  assert.equal(s.git(["rev-parse", "--abbrev-ref", "HEAD"], s.checkout).trim(), "main", "the person's checkout stays on its branch");
});

test("nothing is prepared or published for an area the review did not approve", async () => {
  const s = setup();
  await assert.rejects(s.tools.prepareArea("A2"), /A2 has no approval/);
  await assert.rejects(s.tools.publishArea("A2", { fields: fields() }), /A2 has no approval/);
  await assert.rejects(s.tools.prepareArea("main"), /not an area id/);
});

test("publish_area commits, pushes and opens one draft, then updates its body on the next call", async () => {
  const s = setup({ runs: [{ workflowName: "docs-links", conclusion: "failure", headSha: "n" }, { workflowName: "test", conclusion: "success", headSha: "n" }, { workflowName: "old", conclusion: "failure", headSha: "o" }] });
  const worktree = await published(s);
  assert.equal(s.git(["log", "-1", "--format=%s", "pq/a1"], s.checkout).trim(), "feat(auth): accept ML-DSA-65 tokens");
  assert.equal(s.git(["rev-parse", "pq/a1"], path.join(s.root, "remote.git")).trim(), s.git(["rev-parse", "HEAD"], worktree).trim());
  assert.equal(s.calls.filter((c) => c.startsWith("pr create --draft --head pq/a1")).length, 1);
  const body = fs.readFileSync(path.join(s.out, "bodies", "a1.md"), "utf8");
  assert.match(body, /## Removing the classical path\n\nOnce no RS256 token/);
  assert.match(body, /`docs-links` already fails on the default branch/);
  assert.doesNotMatch(body, /`old`/);
  assert.equal(s.decisions().A1.pull_request, "https://github.com/acme/app/pull/1");

  fs.writeFileSync(path.join(worktree, "src", "tokens.ts"), "// a review fix\n");
  await s.tools.publishArea("A1", { message: "fix: review", fields: fields({ title: "feat(auth): retitled" }) });
  assert.equal(s.calls.filter((c) => c.startsWith("pr create")).length, 1);
  assert.ok(s.calls.some((c) => c.startsWith("pr edit pq/a1 --title feat(auth): retitled")));
});

test("publish_area commits as the Recipe where no one is set to commit, and pushes to the remote the person's branch tracks", async () => {
  const s = setup({ remotes: ["fork", "upstream"] });
  s.git(["push", "-q", "-u", "upstream", "main"], s.checkout);
  const { worktree } = await s.tools.prepareArea("A1");
  s.git(["config", "--unset", "user.name"], s.checkout);
  s.git(["config", "--unset", "user.email"], s.checkout);
  // Git would otherwise guess an address from the machine.
  s.git(["config", "user.useConfigOnly", "true"], s.checkout);
  fs.writeFileSync(path.join(worktree, "x.txt"), "x\n");
  const env = { ...process.env };
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.EMAIL = "";
  try {
    await s.tools.publishArea("A1", { message: "m", fields: fields() });
  } finally {
    process.env = env;
  }
  assert.equal(s.git(["log", "-1", "--format=%an <%ae>", "pq/a1"], s.checkout).trim(), `${COMMITTER.name} <${COMMITTER.email}>`);
  assert.ok(s.calls.some((c) => c.startsWith("pr create --draft --head pq/a1")));
});

test("publish_area hands back a commit the checkout's own rules refuse, with git's message", async () => {
  const s = setup();
  const { worktree } = await s.tools.prepareArea("A1");
  s.git(["config", "commit.gpgsign", "true"], worktree);
  s.git(["config", "gpg.program", "false"], worktree);
  fs.writeFileSync(path.join(worktree, "x.txt"), "x\n");
  await assert.rejects(s.tools.publishArea("A1", { message: "m", fields: fields() }), /git commit failed in .*Commit there yourself/s);
});

test("wait_ci records pass, fail, pending, and none only with its evidence", async () => {
  const s = setup({ checks: [{ name: "test", bucket: "pending" }] });
  await published(s);
  assert.equal((await s.tools.waitCi("A1", { minutes: 1 })).ci, "pending");
  s.state.checks = [{ name: "test", bucket: "fail" }, { name: "lint", bucket: "pass" }];
  assert.equal((await s.tools.waitCi("A1")).ci, "fail");
  s.state.checks = [{ name: "test", bucket: "pass" }, { name: "docs", bucket: "skipping" }];
  assert.equal((await s.tools.waitCi("A1")).ci, "pass");
  s.state.checks = [];
  const none = await s.tools.waitCi("A1");
  assert.equal(none.ci, "none");
  assert.match(s.decisions().A1.ci_evidence, /No check registered within 180 s/);
});

test("write_brief carries the card's intent, the diff, the logs, the scanner before and after, and the rules", async () => {
  const s = setup();
  const worktree = await published(s);
  fs.mkdirSync(path.join(s.out, "logs", "a1", "base"), { recursive: true });
  fs.writeFileSync(path.join(s.out, "logs", "a1", "base", "npm-test.log"), "ok\n");
  const { brief, prompt, commit } = await s.tools.writeBrief("A1");
  const text = fs.readFileSync(brief, "utf8");
  assert.match(prompt, new RegExp(brief.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(commit, s.git(["rev-parse", "HEAD"], worktree).trim());
  assert.match(text, /-sign\(payload, key, \{ algorithm: 'RS256' \}\)/);
  assert.match(text, /logs\/a1\/base\/npm-test\.log/);
  assert.match(text, /`src\/tokens\.ts`: base jwt-alg; head nothing/);
  assert.match(text, /pq-targets\/SKILL\.md/);
  assert.match(text, /PQ-TRANSITION/);
  assert.match(text, /"area": "A1"/);
});

test("compare_scans names the classical candidates a change brings in, outside tests", () => {
  const c = (p, pattern, extra = {}) => ({ path: p, line: 1, pattern, pq: false, test: false, ...extra });
  const before = { candidates: [c("src/tokens.ts", "jwt-alg")] };
  const after = { candidates: [c("src/tokens.ts", "jwt-alg"), c("src/new.ts", "rsa"), c("test/x.test.ts", "rsa", { test: true }), c("src/pq.ts", "mlkem", { pq: true })] };
  const result = compareScans(before, after, [finding({ places: [{ path: "src/tokens.ts", line: 1 }] })]);
  assert.deepEqual(result.new_classical, ["src/new.ts: rsa"]);
  assert.deepEqual(result.cited, [{ path: "src/tokens.ts", base: "jwt-alg", head: "jwt-alg" }]);
});

test("record_review keeps each reply as given, decides its verdict from its problems, and keeps at most two", async () => {
  const s = setup();
  await published(s);
  const blocking = { place: "a:1", severity: "blocking", fix: "f" };
  const first = passing({ verdict: "pass", problems: [blocking] });
  assert.equal(s.tools.recordReview("A1", { reply: `\`\`\`json\n${JSON.stringify(first)}\n\`\`\`` }).verifier, "fail");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.out, "verification", "A1.json"), "utf8")), first);
  assert.equal(s.tools.recordReview("A1", { reply: passing() }).review, 2);
  assert.ok(fs.existsSync(path.join(s.out, "verification", "A1.2.json")));
  assert.equal(s.tools.recordReview("A1", { reply: passing() }).recorded, false);
});

test("a reply with no verdict, or a review that ended, is recorded interrupted and ends the area's review", async () => {
  for (const input of [{ reply: "I could not read the brief." }, { interrupted: "the reviewer's model has no credential" }]) {
    const s = setup();
    await published(s);
    assert.equal(s.tools.recordReview("A1", input).verifier, "interrupted");
    assert.match(fs.readFileSync(path.join(s.out, "verification", "A1.md"), "utf8"), /Review 1 was interrupted/);
    assert.equal(s.tools.recordReview("A1", { reply: passing() }).recorded, false);
  }
});

test("record_area records an outcome that is not a pull request, for an approved area", async () => {
  const s = setup();
  assert.deepEqual(s.tools.recordArea("A1", { outcome: "not_needed" }), { recorded: true, outcome: "not_needed" });
  assert.equal(s.decisions().A1.outcome, "not_needed");
  assert.equal(s.tools.recordArea("A1", { outcome: "pr_open" }).recorded, false);
  assert.throws(() => s.tools.recordArea("A2", { outcome: "blocked" }), /A2 has no approval/);
});

test("write_summary takes each area's decision from the person's answers", async () => {
  const s = setup();
  const answers = new Map([["a1", "approved"]]);
  const tools = createTools({ out: s.out, run: async () => "", approved: () => new Set(["a1"]), answers: () => answers });
  tools.recordArea("A1", { outcome: "human_task" });
  const summary = tools.writeSummary();
  assert.deepEqual([summary.areas[0].decision, summary.areas[0].outcome], ["approved", "human_task"]);
});

test("mark_ready marks the draft ready only on green CI and a passing review of the head, and the summary agrees", async () => {
  const s = setup({ checks: [{ name: "test", bucket: "pass" }] });
  const worktree = await published(s);
  const headSha = s.git(["rev-parse", "HEAD"], worktree).trim();
  s.tools.recordReview("A1", { independent_review: true });
  assert.deepEqual((await s.tools.markReady("A1")).unmet, ["no review is recorded, and the person did not decline one"]);
  assert.deepEqual(s.state.ready, []);

  s.tools.recordReview("A1", { reply: passing({ commit: "an-older-commit" }) });
  assert.match((await s.tools.markReady("A1")).unmet[0], /not the head/);

  s.tools.recordReview("A1", { reply: passing({ commit: headSha }) });
  assert.equal((await s.tools.markReady("A1")).ready, true);
  assert.deepEqual(s.state.ready, ["pq/a1"]);
  const d = s.decisions();
  d.A1.decision = "approved";
  fs.writeFileSync(path.join(s.out, "decisions.json"), JSON.stringify(d));
  fs.writeFileSync(path.join(s.out, "run.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(s.out, "run.json"), "utf8")), run_status: "complete" }));
  const summary = summarize(s.out);
  assert.deepEqual([summary.areas[0].outcome, summary.areas[0].verifier, summary.areas[0].ci, summary.areas[0].reviews], ["pr_open", "pass", "pass", 2]);
});

test("mark_ready leaves a draft with the reason the summary accepts", async () => {
  for (const [label, prep, expected] of [
    ["CI failing, no review asked", (s) => { s.state.checks = [{ name: "t", bucket: "fail" }]; }, { reason: "checks_failed", ci: "fail", verifier: undefined }],
    ["CI failing after the person said No", (s) => { s.state.checks = [{ name: "t", bucket: "fail" }]; s.tools.recordReview("A1", { independent_review: false }); }, { reason: "checks_failed", ci: "fail", verifier: undefined }],
    ["a blocking problem stands", (s) => { s.state.checks = [{ name: "t", bucket: "pass" }]; s.tools.recordReview("A1", { reply: passing({ verdict: "fail", problems: [{ place: "a:1", severity: "blocking", fix: "f" }] }) }); }, { reason: "review_failed", ci: "pass", verifier: "fail" }],
    ["interrupted", (s) => { s.state.checks = [{ name: "t", bucket: "pending" }]; s.tools.recordReview("A1", { interrupted: "no reply" }); }, { reason: "review_failed", ci: "pending", verifier: "interrupted" }],
  ]) {
    const s = setup();
    await published(s);
    prep(s);
    assert.equal((await s.tools.markReady("A1")).ready, false, label);
    const d = s.decisions();
    assert.deepEqual({ reason: d.A1.reason, ci: d.A1.ci, verifier: d.A1.verifier }, expected, label);
    d.A1.decision = "approved";
    fs.writeFileSync(path.join(s.out, "decisions.json"), JSON.stringify(d));
    assert.equal(summarize(s.out).areas[0].outcome, "pr_draft", label);
  }
});

test("mark_ready after No marks it ready without a review", async () => {
  const s = setup({ checks: [{ name: "t", bucket: "pass" }] });
  await published(s);
  s.tools.recordReview("A1", { independent_review: false });
  assert.equal((await s.tools.markReady("A1")).ready, true);
  const d = s.decisions();
  assert.deepEqual([d.independent_review, d.A1.outcome, d.A1.verifier], [false, "pr_open", "skipped"]);
});

test("prepare_area checks out a pq branch an earlier run left, and publish_area still opens the draft when the default branch's runs cannot be read", async () => {
  const s = setup();
  s.git(["branch", "pq/a1"], s.checkout);
  const { worktree } = await s.tools.prepareArea("A1");
  assert.equal(s.git(["rev-parse", "--abbrev-ref", "HEAD"], worktree).trim(), "pq/a1");
  fs.writeFileSync(path.join(worktree, "y.txt"), "y\n");
  const broken = createTools({
    out: s.out,
    approved: () => new Set(["a1"]),
    run: async (command, args, cwd) => {
      if (command === "gh" && args[0] === "run") throw new Error("HTTP 502");
      return command === "gh" ? (args[1] === "create" ? "https://github.com/acme/app/pull/9\n" : args[1] === "view" ? Promise.reject(new Error("no pull requests found")) : "main\n") : execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    },
  });
  const result = await broken.publishArea("A1", { message: "m", fields: fields() });
  assert.equal(result.preexisting_failures, null);
  assert.equal(s.decisions().A1.preexisting_failures.length, 0);
  assert.match(fs.readFileSync(path.join(s.out, "bodies", "a1.md"), "utf8"), /Not read: the Git host did not list/);
});

test("a check whose workflow already fails on the default branch does not hold the draft back", async () => {
  const s = setup({ runs: [{ workflowName: "docs-links", conclusion: "failure", headSha: "n" }] });
  await published(s);
  s.state.checks = [{ name: "links", bucket: "fail", workflow: "docs-links" }, { name: "test", bucket: "pass", workflow: "ci" }];
  assert.equal((await s.tools.waitCi("A1")).ci, "pass");
  s.tools.recordReview("A1", { independent_review: false });
  assert.equal((await s.tools.markReady("A1")).ready, true);
  s.state.checks = [{ name: "test", bucket: "fail", workflow: "ci" }];
  assert.equal((await s.tools.waitCi("A1")).ci, "fail");
});

// A stand-in for the agent tool's review action: each model answers as given.
function reviewer(answers) {
  const asked = [];
  const runTool = async (name, args) => {
    asked.push(args.model ?? "default");
    const answer = answers[args.model ?? "default"];
    return { isError: false, result: { content: [{ type: "text", text: answer }] } };
  };
  return { asked, runTool };
}

test("review_area runs the review on the preferred model, and on the lead's own when the preferred one has no credential", async () => {
  const s = setup();
  const worktree = await published(s);
  const head = s.git(["rev-parse", "HEAD"], worktree).trim();
  const ok = `run agent-run-2 (reviewer: reviewer) [completed · 00:41]\n${JSON.stringify(passing({ commit: head }))}`;
  const r = reviewer({
    default: 'run agent-run-1 (reviewer: reviewer) [failed · 00:00] Agent failed: No credential for model provider "openai": set OPENAI_API_KEY, or pass a CredentialStore via credentials',
    "anthropic/claude-opus-5-5": ok,
  });
  const result = await s.tools.reviewArea("A1", {}, { runTool: r.runTool, models: [null, "anthropic/claude-opus-5-5"] });
  assert.deepEqual(r.asked, ["default", "anthropic/claude-opus-5-5"]);
  assert.equal(result.verifier, "pass");
  assert.equal(result.model, "anthropic/claude-opus-5-5");
  assert.match(result.unavailable[0], /No credential/);
  assert.ok(fs.existsSync(path.join(s.out, "briefs", "review-a1.md")));
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.out, "verification", "A1.json"), "utf8")).commit, head);
});

test("review_area uses the preferred model when it runs, and records a reviewer that fails for another reason as interrupted", async () => {
  const s = setup();
  await published(s);
  const r = reviewer({ default: `run agent-run-1 (reviewer: reviewer) [completed · 00:30]\n${JSON.stringify(passing({ verdict: "fail", problems: [{ place: "a:1", severity: "blocking", fix: "f" }] }))}` });
  const first = await s.tools.reviewArea("A1", {}, { runTool: r.runTool, models: [null, "anthropic/claude-opus-5-5"] });
  assert.deepEqual([r.asked, first.verifier], [["default"], "fail"]);

  const s2 = setup();
  await published(s2);
  const r2 = reviewer({ default: "run agent-run-1 (reviewer: reviewer) [failed · 03:00] Agent failed: the provider returned 529 overloaded" });
  assert.equal((await s2.tools.reviewArea("A1", {}, { runTool: r2.runTool, models: [null, "x/y"] })).verifier, "interrupted");
  assert.deepEqual(r2.asked, ["default"]);
});

test("review_area records interrupted when no model can run the review", async () => {
  const s = setup();
  await published(s);
  const none = 'run agent-run-1 (reviewer: reviewer) [failed · 00:00] Agent failed: No credential for model provider "x"';
  const r = reviewer({ default: none, "x/y": none });
  const result = await s.tools.reviewArea("A1", {}, { runTool: r.runTool, models: [null, "x/y"] });
  assert.equal(result.verifier, "interrupted");
  assert.equal(result.unavailable.length, 2);
});

test("write_summary records how the run ended", async () => {
  const s = setup();
  const summary = s.tools.writeSummary({ status: "incomplete", reason: "awaiting_grant" });
  assert.deepEqual([summary.run_status, summary.reason], ["incomplete", "awaiting_grant"]);
  const run = JSON.parse(fs.readFileSync(path.join(s.out, "run.json"), "utf8"));
  assert.deepEqual([run.run_status, run.reason, run.repository], ["incomplete", "awaiting_grant", "acme/app"]);
  assert.equal(s.tools.writeSummary({ status: "complete" }).run_status, "complete");
});

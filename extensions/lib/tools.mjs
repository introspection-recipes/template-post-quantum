// The lead's tools for an approved area: the worktrees, publishing the draft,
// waiting on its CI, the review brief and reply, marking it ready, and the
// summary. They hold the Git and Git-host steps every pull request takes, so
// the lead spends its attention on the cryptography. Nothing here is specific
// to post-quantum but the branch prefix, the body's sections and the brief's
// rules, so another Recipe can take the file.
//
// When a step does not fit the environment (an unexpected remote, a commit
// the configuration refuses, a Git host gh cannot reach), the tool throws with
// git's or gh's own message, and the lead does that step itself; the gate
// still checks it.
//
// `run(command, args, cwd)` resolves to stdout and rejects with an Error that
// carries `stdout` and `stderr`; tests pass a stub. `sleep(ms)` waits.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderBody } from "../../skills/pq-fix/body.mjs";
import { summarize } from "../../skills/pq-fix/summary.mjs";
import { scan } from "../../skills/pq-scan/scan.mjs";

export const BRANCH_PREFIX = "pq/";
// Who commits where the checkout names no one.
export const COMMITTER = { name: "Post-quantum check", email: "post-quantum-check@users.noreply.localhost" };
const OUTCOMES = new Set(["not_needed", "blocked", "human_task", "waiting"]);
const RECIPE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback);
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A check's bucket in `gh pr checks --json bucket`.
const PASSING = new Set(["pass", "skipping"]);
const FAILED_RUN = new Set(["failure", "timed_out", "startup_failure", "action_required"]);

// `approved()` is the set of area keys the person approved, and
// `answers()` the person's last answer for each area's card.
export function createTools({ out, run, approved, answers = () => new Map(), sleep = realSleep, now = () => Date.now() }) {
  const runFile = () => readJson(path.join(out, "run.json"), {});
  const decisionsFile = path.join(out, "decisions.json");
  const decisions = () => readJson(decisionsFile, {});
  const record = (id, fields) => {
    const all = decisions();
    all[id] = { ...(all[id] ?? {}), ...fields };
    writeJson(decisionsFile, all);
    return all[id];
  };
  const worktree = (name) => path.join(out, "worktrees", name);
  const need = (area) => {
    const key = String(area ?? "").trim().toLowerCase();
    if (!/^a[1-8]$/.test(key)) throw new Error(`${area} is not an area id: A1 to A8, as on its card.`);
    if (!approved().has(key)) throw new Error(`${key.toUpperCase()} has no approval from the person's review, so nothing is prepared or published for it.`);
    return { key, id: key.toUpperCase(), branch: `${BRANCH_PREFIX}${key}`, dir: worktree(key), base: worktree(`${key}-base`) };
  };
  const git = (args, cwd) => run("git", args, cwd);
  const gh = (args, cwd) => run("gh", args, cwd);
  const head = async (dir) => (await git(["rev-parse", "HEAD"], dir)).trim();
  const prUrl = async (branch, cwd) => {
    try {
      return (await gh(["pr", "view", branch, "--json", "url", "--jq", ".url"], cwd)).trim() || null;
    } catch {
      return null;
    }
  };

  // The remote to push to: the only one, the one the person's branch tracks,
  // the one whose address names the repository, or origin.
  async function remote(dir) {
    const names = (await git(["remote"], dir)).split("\n").map((n) => n.trim()).filter(Boolean);
    if (names.length === 0) throw new Error("The checkout has no remote to push to.");
    if (names.length === 1) return names[0];
    const { checkout, repository } = runFile();
    const tracked = await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], checkout ?? dir).then((r) => r.trim().split("/")[0], () => null);
    if (tracked && names.includes(tracked)) return tracked;
    for (const name of names) {
      const url = await git(["remote", "get-url", name], dir).catch(() => "");
      if (repository && url.includes(repository)) return name;
    }
    return names.includes("origin") ? "origin" : names[0];
  }

  // The workflows failing on the default branch's newest commit that has runs,
  // or null when the Git host cannot say.
  async function preexistingFailures(dir) {
    try {
      return await failingOnDefault(dir);
    } catch {
      return null;
    }
  }
  async function failingOnDefault(dir) {
    const base = (await gh(["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"], dir)).trim();
    const runs = JSON.parse((await gh(["run", "list", "--branch", base, "--limit", "20", "--json", "workflowName,conclusion,headSha"], dir)) || "[]");
    if (runs.length === 0) return [];
    const newest = runs[0].headSha;
    return [...new Set(runs.filter((r) => r.headSha === newest && FAILED_RUN.has(r.conclusion)).map((r) => r.workflowName))];
  }

  async function checksOf(branch, cwd) {
    try {
      return JSON.parse((await gh(["pr", "checks", branch, "--json", "name,bucket,workflow"], cwd)) || "[]");
    } catch (error) {
      // gh exits non-zero while checks fail or run, and prints them all the same.
      const stdout = String(error.stdout ?? "").trim();
      if (stdout.startsWith("[")) return JSON.parse(stdout);
      if (/no checks reported/i.test(`${error.stderr ?? ""}${error.message}`)) return [];
      throw error;
    }
  }

  const prHeadOf = async (branch, cwd) => (await gh(["pr", "view", branch, "--json", "headRefOid", "--jq", ".headRefOid"], cwd)).trim();

  // A check fails CI only when its workflow is not already failing on the
  // default branch, as publish_area recorded.
  const ciOf = (checks, preexisting = []) => {
    if (checks.some((c) => c.bucket === "pending")) return "pending";
    if (checks.some((c) => !PASSING.has(c.bucket) && !preexisting.includes(c.workflow))) return "fail";
    return "pass";
  };

  // The last review's file and verdict, from what record_review wrote.
  function lastReview(key, id) {
    const dir = path.join(out, "verification");
    const second = path.join(dir, `${id}.2.json`);
    const first = path.join(dir, `${id}.json`);
    const file = fs.existsSync(second) ? second : fs.existsSync(first) ? first : null;
    return { file, count: [first, second].filter((f) => fs.existsSync(f)).length, reply: file ? readJson(file) : null };
  }

  return {
    // The unchanged code at the recorded commit, detached, and the area's own
    // branch from that commit. Running it again returns the same paths.
    async prepareArea(area) {
      const { key, branch, dir, base } = need(area);
      const { checkout, commit } = runFile();
      if (!checkout || !commit) throw new Error("run.json has no checkout and commit yet: pq-connect writes them.");
      if (!fs.existsSync(base)) await git(["-C", checkout, "worktree", "add", "--detach", base, commit], checkout);
      if (!fs.existsSync(dir)) {
        // A branch left from an earlier run is checked out as it stands.
        const exists = await git(["-C", checkout, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], checkout).then(() => true, () => false);
        await git(["-C", checkout, "worktree", "add", ...(exists ? [dir, branch] : ["-b", branch, dir, commit])], checkout);
      }
      return { base, worktree: dir, branch, commit };
    },

    // Commits what is staged or changed in the area's worktree when `message`
    // is given, pushes the branch, and opens its draft or rewrites the title
    // and body of the one already open.
    async publishArea(area, { message, fields }) {
      const { key, id, branch, dir } = need(area);
      if (!fs.existsSync(dir)) throw new Error(`No worktree for ${id}: call prepare_area first.`);
      if (message && (await git(["status", "--porcelain"], dir)).trim()) {
        await git(["add", "-A"], dir);
        try {
          await git(["commit", "-m", message], dir);
        } catch (error) {
          // A checkout with no one set to commit gets this Recipe's name.
          if (!/tell me who you are|empty ident|user\.(name|email)/i.test(String(error.stderr ?? error.message))) {
            throw new Error(`git commit failed in ${dir}: ${String(error.stderr || error.message).trim()}\nCommit there yourself, then call publish_area without a message.`);
          }
          await git(["-c", `user.name=${COMMITTER.name}`, "-c", `user.email=${COMMITTER.email}`, "commit", "-m", message], dir);
        }
      }
      const sha = await head(dir);
      await git(["push", "-u", await remote(dir), branch], dir);
      const preexisting = await preexistingFailures(dir);
      const body = path.join(out, "bodies", `${key}.md`);
      writeJson(path.join(out, "bodies", `${key}.json`), fields);
      fs.writeFileSync(body, renderBody(fields, { preexisting }));
      let url = await prUrl(branch, dir);
      if (url) await gh(["pr", "edit", branch, "--title", fields.title, "--body-file", body], dir);
      else url = (await gh(["pr", "create", "--draft", "--head", branch, "--title", fields.title, "--body-file", body], dir)).trim().split("\n").pop();
      record(id, { pull_request: url, pushed: sha, preexisting_failures: preexisting ?? [] });
      return { pull_request: url, commit: sha, preexisting_failures: preexisting };
    },

    // Waits for the draft's checks on the commit last pushed: up to 3 minutes
    // for them to register, then until they finish or `minutes` pass. Records
    // the state; a later call carries on waiting.
    async waitCi(area, { minutes = 15, interval = 20_000 } = {}) {
      const { id, branch, dir } = need(area);
      const pushed = decisions()[id]?.pushed;
      if (!pushed) throw new Error(`${id} has no pushed commit: call publish_area first.`);
      const start = now();
      // The Git host can take a moment to show a push on the pull request.
      let prHead = await prHeadOf(branch, dir);
      while (prHead !== pushed && now() - start < 180_000) {
        await sleep(interval);
        prHead = await prHeadOf(branch, dir);
      }
      if (prHead !== pushed) throw new Error(`The pull request's head is ${prHead}, not the commit last pushed (${pushed}).`);
      const deadline = start + Math.min(minutes, 60) * 60_000;
      let checks = await checksOf(branch, dir);
      const preexisting = decisions()[id]?.preexisting_failures ?? [];
      while (now() < deadline && (checks.length === 0 ? now() - start < 180_000 : ciOf(checks) === "pending")) {
        await sleep(interval);
        checks = await checksOf(branch, dir);
      }
      if (checks.length === 0) {
        const runs = JSON.parse((await gh(["run", "list", "--branch", branch, "--event", "pull_request", "--limit", "5", "--json", "workflowName"], dir)) || "[]");
        if (runs.length) {
          record(id, { ci: "pending", ci_commit: pushed });
          return { ci: "pending", checks: [], note: "Workflows ran for the branch, but no check registered yet." };
        }
        const evidence = `No check registered within ${Math.round((now() - start) / 1000)} s of ${pushed}, and gh run list --event pull_request lists no run for ${branch}.`;
        record(id, { ci: "none", ci_evidence: evidence, ci_commit: pushed });
        return { ci: "none", checks: [], evidence };
      }
      const ci = ciOf(checks, preexisting);
      record(id, { ci, ci_commit: pushed });
      return { ci, checks };
    },

    // Writes the review brief to briefs/review-<id>.md and returns its path,
    // for the agent tool's review action. `since` scopes a second review to
    // the commits after the one reviewed.
    async writeBrief(area, { since } = {}) {
      const { key, id, dir, base } = need(area);
      const { commit } = runFile();
      const sha = await head(dir);
      const diff = await git(["diff", since ? `${since}..${sha}` : `${commit}...${sha}`], dir);
      const findings = readJson(path.join(out, "findings.json"), []);
      const areaDef = readJson(path.join(out, "areas.json"), []).find((a) => a.id === id);
      if (!areaDef) throw new Error(`${id} is not in areas.json.`);
      const own = findings.filter((f) => areaDef.findings.includes(f.id));
      const cards = readJson(path.join(out, "cards", "index.json"), []);
      const card = cards.find((c) => new RegExp(`(^|/)\\d+-${key}-`).test(c.path));
      const logs = ["base", "head"].flatMap((side) => {
        const d = path.join(out, "logs", key, side);
        return fs.existsSync(d) ? fs.readdirSync(d).map((f) => path.join(d, f)) : [];
      });
      const comparison = compareScans(fs.existsSync(base) ? scan(base) : null, scan(dir), own);
      const previous = since ? lastReview(key, id) : null;
      const brief = renderBrief({ id, card: card?.path, areaDef, own, commit, sha, since, url: decisions()[id]?.pull_request, dir, diff, logs, comparison, previous: previous?.file });
      const file = path.join(out, "briefs", `review-${key}${since ? ".2" : ""}.md`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, brief);
      return { brief: file, commit: sha, prompt: `Review the pull request the brief at ${file} describes. Read the brief first, in full.` };
    },

    // Reviews the area's pull request: writes the brief, starts the agent
    // tool's review on the first model that can run it, and records the reply.
    // `models` is the order to try, `null` for the library's default reviewer,
    // a model of another family; a model with no credential, or one the
    // session cannot serve, gives way to the next, so the review still runs on
    // the lead's own model where no other is available. `runTool(name, args)`
    // runs another tool and resolves to its outcome.
    async reviewArea(area, { since } = {}, { runTool, models = [null] }) {
      need(area);
      const { brief, prompt } = await this.writeBrief(area, { since });
      const tried = [];
      for (const model of [...new Set(models)]) {
        const outcome = await runTool("agent", { action: "review", prompt, wait: true, ...(model ? { model } : {}) });
        const text = (outcome?.result?.content ?? []).filter((p) => p?.type === "text").map((p) => p.text).join("\n");
        const failed = outcome?.isError || /\[failed\b/.test(text.split("\n")[0] ?? "");
        if (failed && UNAVAILABLE.test(text)) {
          tried.push(`${model ?? "the default reviewer"}: ${text.split("\n")[0].slice(0, 200)}`);
          continue;
        }
        const reply = failed ? undefined : jsonIn(text);
        const recorded = this.recordReview(area, reply ? { reply } : { interrupted: failed ? text.split("\n")[0].slice(0, 300) : "the reviewer's reply held no JSON" });
        return { ...recorded, model: model ?? "default", brief, ...(tried.length ? { unavailable: tried } : {}) };
      }
      return { ...this.recordReview(area, { interrupted: `no reviewer model could run: ${tried.join("; ")}` }), brief, unavailable: tried };
    },

    // Records the person's answer on a review by a different model, or a
    // review's reply, unchanged, or a review that ended without a verdict.
    recordReview(area, { independent_review, reply, interrupted }) {
      const { key, id } = need(area);
      if (typeof independent_review === "boolean") {
        const all = decisions();
        all.independent_review = independent_review;
        writeJson(decisionsFile, all);
      }
      if (reply === undefined && interrupted === undefined) return { independent_review: decisions().independent_review ?? null };
      if (decisions()[id]?.verifier === "interrupted") return { recorded: false, note: `${id}'s review was interrupted, which ended its review.` };
      const { count } = lastReview(key, id);
      if (count >= 2) return { recorded: false, note: `${id} has had its two reviews.` };
      let parsed = null;
      try {
        parsed = typeof reply === "string" ? JSON.parse(reply.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")) : reply;
      } catch {
        parsed = null;
      }
      // A reply with no problems list gave no verdict: the review was interrupted.
      if (interrupted !== undefined || !Array.isArray(parsed?.problems)) {
        const note = path.join(out, "verification", `${id}.md`);
        fs.mkdirSync(path.dirname(note), { recursive: true });
        fs.appendFileSync(note, `Review ${count + 1} was interrupted: ${interrupted ?? "the reply held no problems list"}\n`);
        record(id, { verifier: "interrupted" });
        return { verifier: "interrupted" };
      }
      // The verdict follows from the problems: a review fails only on a blocking one.
      const blocking = parsed.problems.filter((p) => p?.severity === "blocking").length;
      const verdict = blocking > 0 ? "fail" : "pass";
      writeJson(path.join(out, "verification", `${id}${count === 1 ? ".2" : ""}.json`), parsed);
      record(id, { verifier: verdict });
      return { verifier: verdict, review: count + 1, blocking, minor: parsed.problems.length - blocking };
    },

    // Records an approved area's outcome when it is not a pull request.
    recordArea(area, { outcome, reason }) {
      const { id } = need(area);
      if (!OUTCOMES.has(outcome)) return { recorded: false, note: `publish_area and mark_ready record a pull request's outcome; this records ${[...OUTCOMES].join(", ")}.` };
      record(id, { outcome, reason: reason ?? undefined });
      return { recorded: true, outcome };
    },

    // Marks the draft ready when its head is the commit last pushed, its
    // checks pass, and its last review passed or the person declined one.
    // Otherwise lists what is unmet, and records why it stays a draft.
    async markReady(area) {
      const { key, id, branch, dir } = need(area);
      const d = decisions()[id] ?? {};
      const review = decisions().independent_review;
      if (!d.pushed) throw new Error(`${id} has no pushed commit: call publish_area first.`);
      const prHead = await prHeadOf(branch, dir);
      if (prHead !== d.pushed) throw new Error(`The pull request's head is ${prHead}, not the commit last pushed (${d.pushed}).`);
      const checks = await checksOf(branch, dir);
      const ci = checks.length ? ciOf(checks, d.preexisting_failures ?? []) : d.ci === "none" && d.ci_commit === d.pushed ? "none" : "pending";
      const last = lastReview(key, id);
      const verifier = review === false ? "skipped" : d.verifier === "interrupted" ? "interrupted" : last.reply ? (last.reply.problems.some((p) => p.severity === "blocking") ? "fail" : "pass") : null;
      const unmet = [];
      if (!["pass", "none"].includes(ci)) unmet.push(`CI is ${ci} on ${d.pushed}`);
      if (verifier === null) unmet.push("no review is recorded, and the person did not decline one");
      else if (!["pass", "skipped"].includes(verifier)) unmet.push(`the last review is ${verifier}`);
      if (verifier === "pass" && last.reply?.commit && last.reply.commit !== d.pushed) {
        unmet.push(`the last review read ${last.reply.commit}, not the head ${d.pushed}; have the commits since reviewed`);
      }
      if (unmet.length) {
        const reason = ["fail", "interrupted"].includes(verifier) ? "review_failed" : ci === "fail" ? "checks_failed" : ci === "pending" ? "checks_pending" : null;
        // A draft keeps the last review's verdict; `skipped` belongs to a
        // pull request marked ready, so a draft after No carries none.
        if (reason) record(id, { outcome: "pr_draft", reason, ci, verifier: verifier === "skipped" ? undefined : verifier ?? undefined });
        return { ready: false, unmet };
      }
      await gh(["pr", "ready", branch], dir);
      record(id, { outcome: "pr_open", ci, verifier, reason: undefined });
      return { ready: true, unmet: [] };
    },

    // Records how the run ended in run.json, and writes summary.json, with
    // each area's decision from the person's answers.
    writeSummary({ status = "complete", reason } = {}) {
      writeJson(path.join(out, "run.json"), { ...runFile(), run_status: status, ...(reason ? { reason } : {}) });
      const all = decisions();
      for (const a of readJson(path.join(out, "areas.json"), [])) {
        const answer = answers().get(a.id.toLowerCase());
        if (answer) all[a.id] = { ...(all[a.id] ?? {}), decision: answer };
      }
      writeJson(decisionsFile, all);
      const summary = summarize(out);
      writeJson(path.join(out, "summary.json"), summary);
      return summary;
    },
  };
}

// A reviewer run that failed for its model, not for the review.
const UNAVAILABLE = /No credential for model provider|model is not available|Unknown model|not found for provider|No API key/i;

// The JSON object in a reply: the reviewer answers with JSON only, after the
// run's status line.
function jsonIn(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

// What the scanner sees at each place the area's findings cite, before and
// after, and the classical candidates the change brought in, outside tests.
export function compareScans(before, after, findings) {
  const key = (c) => `${c.path}\0${c.pattern}`;
  const tally = (result, keep) => {
    const counts = new Map();
    for (const c of result?.candidates ?? []) if (keep(c)) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
    return counts;
  };
  const places = [...new Set(findings.flatMap((f) => f.places.map((p) => p.path)))];
  const at = (result, file) => (result?.candidates ?? []).filter((c) => c.path === file);
  const describe = (list) => (list.length ? [...new Set(list.map((c) => `${c.pattern}${c.pq ? " (post-quantum)" : ""}`))].join(", ") : "nothing");
  const cited = places.map((file) => ({ path: file, base: before ? describe(at(before, file)) : "not scanned", head: describe(at(after, file)) }));
  const old = tally(before, () => true);
  const added = [...tally(after, (c) => !c.test && !c.pq)].filter(([k, n]) => n > (old.get(k) ?? 0)).map(([k]) => k.replace("\0", ": "));
  return { cited, new_classical: before ? added : null };
}

function renderBrief({ id, card, areaDef, own, commit, sha, since, url, dir, diff, logs, comparison, previous }) {
  const targets = path.join(RECIPE, "skills", "pq-targets", "SKILL.md");
  const references = path.join(RECIPE, "skills", "pq-targets", "references");
  const list = (items) => (items.length ? items.map((x) => `- ${x}`).join("\n") : "- none");
  return [
    `# Review of ${id}${since ? ", second review" : ""}`,
    "",
    "## The intent",
    "",
    card ? `The card the person approved: \`${card}\`. Read it.` : null,
    `**What changes.** ${areaDef.change}`,
    `**What keeps working.** ${areaDef.keeps}`,
    "",
    "The findings it answers (read each place in the worktree):",
    list(own.map((f) => `${f.id}, ${f.band}: ${f.title} (${f.algorithm}, ${f.role}) at ${f.places.map((p) => `${p.path}${p.line ? `:${p.line}` : ""}`).join(", ")}`)),
    "",
    "## The change",
    "",
    `- Pull request: ${url ?? "not opened yet"}`,
    `- Base: \`${since ?? commit}\`; head: \`${sha}\``,
    `- The changed files, to read around the diff: \`${dir}\``,
    previous ? `- The previous review's reply: \`${previous}\`. Check each blocking problem it lists is fixed, then review only this diff.` : null,
    "",
    "```diff",
    diff.trimEnd(),
    "```",
    "",
    "## The checks the lead ran",
    "",
    "On the unchanged code under `base/`, on the change under `head/`. A failure in both is not one the change caused.",
    "",
    list(logs.map((f) => `\`${f}\``)),
    "",
    "## The scanner, before and after",
    "",
    list(comparison.cited.map((c) => `\`${c.path}\`: base ${c.base}; head ${c.head}`)),
    "",
    comparison.new_classical === null ? "The base was not scanned." : `New classical candidates outside tests: ${comparison.new_classical.length ? comparison.new_classical.join("; ") : "none"}.`,
    "",
    "## The rules the change follows",
    "",
    `Read \`${targets}\`: the row of "Targets" for this kind of use, "Transition window" and "Never". The product facts it relies on are in \`${references}\`. Hybrid groups and modes come from the protocol's standard and the installed library only.`,
    "",
    "## Try to show",
    "",
    list([
      "a place that sets the same thing and was left unchanged",
      "an older protocol version or fallback that bypasses it",
      "a reader, older client or partner the change breaks",
      "a hybrid the change built itself",
      "the classical algorithm removed in the same change, or RS256 no longer accepted",
      "no single switch for the transition, or call sites that bypass it",
      "a default that changes today's behaviour",
      "a setting of the switch (classical only, both, post-quantum only) without a test",
      "a classical path left without its `PQ-TRANSITION` marker",
      "anything the card did not ask for",
      "a disabled check or weakened test",
    ]),
    "",
    `Reply as your instructions say, adding \`"area": "${id}"\`.`,
    "",
  ].filter((line) => line !== null).join("\n");
}

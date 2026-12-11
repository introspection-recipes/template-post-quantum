// Gates every agent of this Recipe (lib/gate.mjs) and gives the lead the tools
// for an approved area (lib/tools.mjs). The person's approvals come from the
// review step's answers in the session's own record; a person answering the
// review is the only way an area is approved.
//
// The imports are static: Recipes' loader points a static import of
// `@introspection-ai/recipes` and `typebox` at the host's copies.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { getRecipeSessionContext } from "@introspection-ai/recipes/extensions";
import { Type } from "typebox";

import { createGate } from "./lib/gate.mjs";
import { isLead } from "./lib/session.mjs";
import { createTools } from "./lib/tools.mjs";

const PLATFORM_OUT = "/workspace/outputs/pq";

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stdout, stderr }));
      else resolve(stdout);
    });
  });
}

// Where pq-connect put the output folder: the platform's, or `.pq/` at the
// root of the checkout, found from a directory inside either.
function outDir(cwd) {
  if (fs.existsSync(path.join(PLATFORM_OUT, "run.json"))) return PLATFORM_OUT;
  const at = cwd.indexOf("/.pq/");
  if (at >= 0) return cwd.slice(0, at + 4);
  if (cwd.endsWith("/.pq")) return cwd;
  let dir = cwd;
  for (;;) {
    if (fs.existsSync(path.join(dir, ".pq", "run.json"))) return path.join(dir, ".pq");
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function place(cwd) {
  const out = outDir(cwd);
  if (!out) return null;
  try {
    const { checkout } = JSON.parse(fs.readFileSync(path.join(out, "run.json"), "utf8"));
    return { checkout, out };
  } catch {
    return null;
  }
}

const Area = Type.String({ description: "The area's id from its card, such as A1." });
const List = (description) => Type.Array(Type.String(), { description });
const Fields = Type.Object({
  title: Type.String({ description: "The pull request's title, in the repository's commit convention." }),
  summary: List("One bold-led line each: what changes, what happens at merge, what a person still does."),
  changes: List("What changed, one line per place or setting, in the repository's terms."),
  switch: Type.String({ description: "The switch that keeps the classical algorithm working beside the new one: its name, where it lives, its default (today's behaviour) and each setting." }),
  deploy: List("The order to deploy and flip the switch in: readers before writers."),
  checks: List("The checks run on the unchanged code and on the change, and what each showed; the workflow that runs any expensive one."),
  rollback: Type.String({ description: "How to roll back by configuration, without a revert." }),
  you_do: List("What a person must still do; empty when nothing."),
  removing_classical_path: Type.String({ description: "When removing the classical path is safe, how to tell, and what the follow-up change deletes (the PQ-TRANSITION markers, the classical keys and their tests)." }),
});
const text = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }], details: value });

export default function postQuantum(pi) {
  let lead = false;
  try {
    lead = isLead(getRecipeSessionContext(pi));
  } catch {
    // No Recipe session context: gate the session as a subagent's, so a
    // session the gate cannot place publishes nothing.
  }
  let cwd = process.cwd();
  const decide = createGate({ lead, place: () => place(cwd) });

  pi.on("tool_call", (event, ctx) => {
    cwd = ctx?.cwd ?? cwd;
    if (lead) {
      const texts = reviewAnswers(ctx);
      if (texts) decide.replaceReviews(texts);
    }
    const reason = decide.check(event.toolName, event.input, cwd);
    if (reason) return { block: true, reason };
  });

  if (!lead) return;
  // Where the session's record cannot be read, a terminal's answer still
  // arrives here.
  pi.on("tool_result", (event) => {
    if (event.toolName === "review_artifacts" && !event.isError) decide.recordReview(event.details);
  });

  const tools = () => {
    const out = outDir(cwd);
    if (!out) throw new Error("No output folder with a run.json yet: pq-connect sets it up.");
    return createTools({ out, run, approved: () => decide.approved, answers: () => decide.decisions });
  };
  const tool = (name, label, description, parameters, call) =>
    pi.registerTool({ name, label, description, parameters, execute: async (_id, params, _signal, _update, ctx) => text(await call(tools(), params, ctx)) });

  tool("prepare_area", "Prepare an area",
    "Make the worktrees for an approved area: the unchanged code at the recorded commit, detached, and the area's pq/ branch from it. Returns their paths; calling it again returns the same ones.",
    Type.Object({ area: Area }), (t, p) => t.prepareArea(p.area));
  tool("publish_area", "Publish an area",
    "Commit the area's worktree when a message is given, push its pq/ branch, and open its draft pull request or rewrite the title and body of the open one, rendered from the fields with the workflows already failing on the default branch. On a git or gh error, do that step yourself and call it again.",
    Type.Object({ area: Area, message: Type.Optional(Type.String({ description: "The commit message, in the repository's convention; omit when you committed yourself." })), fields: Fields }),
    (t, p) => t.publishArea(p.area, { message: p.message, fields: p.fields }));
  tool("wait_ci", "Wait for CI",
    "Wait for the draft's checks on the commit last pushed, up to `minutes` (15 by default, 60 at most), and record their state: pass, fail, pending or none. Call it again to keep waiting.",
    Type.Object({ area: Area, minutes: Type.Optional(Type.Number()) }), (t, p) => t.waitCi(p.area, { minutes: p.minutes }));
  tool("review_area", "Review an area",
    "Have the area's pull request reviewed: writes the brief (the card, its findings, the diff, the check logs, the scanner before and after, the rules), starts the review on a model of another family where one is available and on your own model otherwise, and records the reply. Pass `since`, the commit the first review read, for the second review.",
    Type.Object({ area: Area, since: Type.Optional(Type.String()) }),
    (t, p, ctx) => t.reviewArea(p.area, { since: p.since }, {
      runTool: (name, args) => ctx.executeTool(name, args),
      // The library's default reviewer first, a model of another family; then
      // the lead's own model, which this session can always serve.
      models: [null, ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null],
    }));
  tool("record_review", "Record a review",
    "Record the person's answer on whether a different model reviews the pull requests (independent_review). review_area records each review itself.",
    Type.Object({ area: Area, independent_review: Type.Boolean() }),
    (t, p) => t.recordReview(p.area, { independent_review: p.independent_review }));
  tool("record_area", "Record an area's outcome",
    "Record an approved area's outcome when it is not a pull request: not_needed (the requirement already holds; the evidence is in remediation/), blocked (with why), human_task (its steps are in remediation/) or waiting (what it waits for).",
    Type.Object({ area: Area, outcome: Type.String({ description: "not_needed, blocked, human_task or waiting" }), reason: Type.Optional(Type.String()) }),
    (t, p) => t.recordArea(p.area, { outcome: p.outcome, reason: p.reason }));
  tool("mark_ready", "Mark an area ready",
    "Mark the area's draft ready when its head is the commit last pushed, its checks pass, and its last review passed or the person declined one; otherwise list what is unmet and record why it stays a draft.",
    Type.Object({ area: Area }), (t, p) => t.markReady(p.area));
  tool("write_summary", "Write the summary",
    "Record how the run ended and write summary.json from what the tools recorded. Call it last, on every exit: complete, or incomplete with the reason (not_now, awaiting_grant, or the blocker and where its evidence is).",
    Type.Object({ status: Type.Union([Type.Literal("complete"), Type.Literal("incomplete")]), reason: Type.Optional(Type.String()) }),
    (t, p) => t.writeSummary({ status: p.status, reason: p.reason }));
}

// Every review answer in the session so far, oldest first, or null when the
// session's record cannot be read.
function reviewAnswers(ctx) {
  const entries = ctx?.sessionManager?.getBranch?.();
  if (!Array.isArray(entries)) return null;
  const texts = [];
  for (const entry of entries) {
    const message = entry?.type === "message" ? entry.message : null;
    if (message?.role !== "toolResult" || message.toolName !== "review_artifacts" || message.isError) continue;
    const content = Array.isArray(message.content) ? message.content : [];
    texts.push(content.filter((part) => part?.type === "text").map((part) => part.text).join("\n"));
  }
  return texts;
}

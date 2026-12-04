import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const AGENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agents");
const read = (file) => fs.readFileSync(path.join(AGENTS, file), "utf8");

// The names under an agent file's top-level list, such as `tools:` or `skills:`.
function list(file, key) {
  const m = new RegExp(`^${key}:\\n((?:[ \\t]+-[^\\n]*\\n)+)`, "m").exec(read(file));
  return m ? [...m[1].matchAll(/-\s*([\w-]+)/g)].map((t) => t[1]) : null;
}

const VERIFIER = "pqc-verifier.yaml";
// The base the verifier derives from, and the read-only tools it inherits from it.
const BASE = '"@introspection-ai/recipe-code-review/code-reviewer"';
const BASE_TOOLS = ["bash", "find", "grep", "ls", "read"];

test("no subagent can write or edit a file: each one reports to the lead", () => {
  const subagents = fs.readdirSync(AGENTS).filter((f) => f.endsWith(".yaml") && f !== "agent.yaml");
  assert.ok(subagents.length >= 2);
  for (const file of subagents) {
    // The verifier declares no tools: it inherits the code-reviewer's.
    const names = list(file, "tools") ?? (file === VERIFIER ? BASE_TOOLS : []);
    assert.ok(names.length > 0, file);
    for (const tool of ["write", "edit"]) assert.ok(!names.includes(tool), `${file} has ${tool}`);
  }
});

test("the verifier derives from the shared code-reviewer, on another model family, and keeps its read-only tools", () => {
  const text = read(VERIFIER);
  assert.match(text, new RegExp(`^from: ${BASE.replace(/[./-]/g, "\\$&")}$`, "m"));
  // Setting ai replaces the base's, so the model and the thinking level are both set.
  assert.match(text, /^ai:\n(?:\s+#.*\n)*\s+model: openai\/gpt-6\.2-astra\n\s+thinking_level: medium$/m);
  // No tools of its own: the base's read-only tools stand.
  assert.equal(list(VERIFIER, "tools"), null);
  // Its skills replace the base's, so code-review stays beside the domain skill.
  assert.deepEqual(list(VERIFIER, "skills"), ["code-review", "pq-targets"]);
});

test("the verifier adds only the domain checks; the review method comes from the code-review skill", () => {
  const text = read(VERIFIER);
  assert.match(text, /^system_instructions:\n\s+mode: append$/m);
  // The changed paths come from a range, never a bare diff of a clean worktree.
  assert.match(text, /git diff --name-only <base>\.\.\.<commit>/);
  assert.match(text, /<reviewed>\.\.<commit>/);
  assert.match(text, /PQ-TRANSITION/);
  // The reply is the code-review skill's, with the area added.
  assert.match(text, /the code-review skill's JSON, adding `area`/);
  // What the shared skill covers is not repeated.
  for (const covered of ["send_message", "deliver:", "Never commit", "**blocking**", "A second review is the last", '"severity":']) {
    assert.ok(!text.includes(covered), covered);
  }
});

test("the lead briefs the reviewer and acts on its reply as code-review-lead says", () => {
  assert.ok(list("agent.yaml", "skills").includes("code-review-lead"));
  assert.ok(list("agent.yaml", "subagents").includes("pqc-verifier"));
});

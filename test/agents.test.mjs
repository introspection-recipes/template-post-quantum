import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const AGENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agents");

// The names under an agent file's top-level `tools:` list.
function tools(file) {
  const m = /^tools:\n((?:[ \t]+-[^\n]*\n)+)/m.exec(fs.readFileSync(path.join(AGENTS, file), "utf8"));
  return m ? [...m[1].matchAll(/-\s*([\w-]+)/g)].map((t) => t[1]) : [];
}

test("no subagent can write or edit a file: each one reports to the lead", () => {
  const subagents = fs.readdirSync(AGENTS).filter((f) => f.endsWith(".yaml") && f !== "agent.yaml");
  assert.ok(subagents.length >= 1);
  for (const file of subagents) {
    const names = tools(file);
    assert.ok(names.length > 0, file);
    for (const tool of ["write", "edit"]) assert.ok(!names.includes(tool), `${file} has ${tool}`);
  }
});

test("the lead keeps a subagent, so it has the agent tool and its review action, and declares no reviewer of its own", () => {
  const lead = fs.readFileSync(path.join(AGENTS, "agent.yaml"), "utf8");
  assert.match(lead, /^subagents:\n {2}- pqc-reader\n/m);
  assert.ok(!fs.existsSync(path.join(AGENTS, "pqc-verifier.yaml")));
  assert.doesNotMatch(lead, /verifier/);
});

test("the lead leaves keeping the person informed to the Recipes library", () => {
  const lead = fs.readFileSync(path.join(AGENTS, "agent.yaml"), "utf8");
  assert.doesNotMatch(lead, /Keep the person informed/);
});

test("the lead lists every tool the Recipe registers, and no subagent lists one", () => {
  const source = fs.readFileSync(path.join(AGENTS, "..", "extensions", "post-quantum.mjs"), "utf8");
  const registered = [...source.matchAll(/^\s*tool\("([a-z_]+)"/gm)].map((m) => m[1]);
  assert.equal(registered.length, 7);
  const lead = tools("agent.yaml");
  for (const name of registered) assert.ok(lead.includes(name), `agent.yaml does not list ${name}`);
  for (const file of fs.readdirSync(AGENTS).filter((f) => f.endsWith(".yaml") && f !== "agent.yaml")) {
    for (const name of registered) assert.ok(!tools(file).includes(name), `${file} lists ${name}`);
  }
});

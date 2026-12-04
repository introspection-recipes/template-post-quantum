import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { scan } from "../skills/pq-scan/scan.mjs";

const SAMPLE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-service");

function at(result, file) {
  return result.candidates.filter((c) => c.path === file);
}

test("finds token signing, ECDH, TLS and SSH settings by path and line", () => {
  const result = scan(SAMPLE);
  assert.ok(at(result, "src/auth/tokens.ts").some((c) => c.pattern === "jwt-alg" && c.line === 4));
  const envelope = at(result, "src/exports/envelope.ts").map((c) => c.pattern);
  assert.ok(envelope.includes("ecdh") && envelope.includes("ecdsa"));
  assert.ok(at(result, "deploy/nginx.conf").some((c) => c.pattern === "tls-settings" && c.line === 4));
  assert.ok(at(result, "deploy/sshd_config").some((c) => c.pattern === "ssh-settings" && c.line === 1));
});

test("finds cert-manager key algorithms and Envoy Gateway JWT checks", () => {
  const result = scan(SAMPLE);
  assert.ok(at(result, "deploy/certificate.yaml").some((c) => c.pattern === "cert-manager-key" && c.line === 10));
  assert.ok(at(result, "deploy/security-policy.yaml").some((c) => c.pattern === "envoy-jwt" && c.line === 6));
});

test("marks a hybrid group as post-quantum and a test file as a test", () => {
  const result = scan(SAMPLE);
  assert.ok(at(result, "deploy/edge.yaml").some((c) => c.pq));
  assert.ok(at(result, "test/tokens.test.ts").every((c) => c.test));
  assert.ok(at(result, "src/auth/tokens.ts").every((c) => !c.test));
});

test("never copies source text into its output", () => {
  const serialized = JSON.stringify(scan(SAMPLE));
  assert.ok(!serialized.includes("jwt.sign"));
  assert.ok(!serialized.includes("computeSecret"));
});

test("skips secret files and files holding a private key, recording only where", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-scan-"));
  fs.writeFileSync(path.join(dir, ".env"), "TOKEN_ALG=RS256\n");
  const marker = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
  fs.writeFileSync(path.join(dir, "notes.txt"), `rsa key below\n${marker}\nnot-a-real-key\n`);
  fs.writeFileSync(path.join(dir, "ok.ts"), "const alg = 'ES256';\n");
  const result = scan(dir);
  assert.deepEqual(result.skipped.secret_files, [".env"]);
  assert.deepEqual(result.skipped.private_key_material, [{ path: "notes.txt", line: 2 }]);
  assert.deepEqual(result.candidates.map((c) => c.path), ["ok.ts"]);
  assert.ok(!JSON.stringify(result).includes("not-a-real-key"));
});

test("finds WireGuard configs and in-cluster WireGuard encryption", () => {
  const result = scan(SAMPLE);
  const wg = at(result, "deploy/wg0.conf").filter((c) => c.pattern === "wireguard").map((c) => c.line);
  assert.deepEqual(wg, [1, 4, 6, 7, 8]);
  assert.ok(at(result, "deploy/cilium-values.yaml").some((c) => c.pattern === "wireguard" && c.line === 5));
});

test("skips a WireGuard config that holds a private key", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-scan-"));
  fs.writeFileSync(path.join(dir, "wg1.conf"), `[Interface]\nPrivateKey = ${"A".repeat(43)}=\nListenPort = 51820\n`);
  const result = scan(dir);
  assert.deepEqual(result.skipped.private_key_material, [{ path: "wg1.conf", line: 2 }]);
  assert.equal(result.candidates.length, 0);
});

test("leaves out excluded path prefixes and records them", () => {
  const result = scan(SAMPLE, { exclude: ["./deploy/", "src/auth/tokens.ts"] });
  assert.deepEqual(result.excluded, ["deploy", "src/auth/tokens.ts"]);
  assert.ok(result.candidates.every((c) => !c.path.startsWith("deploy/") && c.path !== "src/auth/tokens.ts"));
  assert.ok(result.candidates.some((c) => c.path === "src/exports/envelope.ts"));
  assert.throws(() => scan(SAMPLE, { exclude: ["../elsewhere"] }), /relative to the repository/);
});

test("in a git work tree, leaves out what .gitignore ignores but keeps untracked files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-scan-git-"));
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
  git("init", "-q");
  fs.writeFileSync(path.join(dir, ".gitignore"), "generated/\n*.cache\n");
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "generated"));
  fs.writeFileSync(path.join(dir, "src", "tracked.ts"), "const alg = 'RS256';\n");
  fs.writeFileSync(path.join(dir, "src", "untracked.ts"), "const curve = 'X25519';\n");
  fs.writeFileSync(path.join(dir, "generated", "out.ts"), "const alg = 'ES256';\n");
  fs.writeFileSync(path.join(dir, "keys.cache"), "ecdsa\n");
  git("add", ".gitignore", "src/tracked.ts");
  const paths = new Set(scan(dir).candidates.map((c) => c.path));
  assert.deepEqual([...paths].sort(), ["src/tracked.ts", "src/untracked.ts"]);
});

test("finds the TLS settings of common servers and the connections to them", () => {
  const result = scan(SAMPLE);
  const has = (file, pattern, line) => at(result, file).some((c) => c.pattern === pattern && c.line === line);
  assert.ok(has("deploy/postgresql.conf", "server-tls", 3));
  assert.ok(has("deploy/pgbouncer.ini", "server-tls", 3) && has("deploy/pgbouncer.ini", "server-tls", 4));
  assert.ok(has("deploy/valkey.conf", "server-tls", 2) && has("deploy/valkey.conf", "server-tls", 3));
  assert.ok(has("deploy/haproxy.cfg", "server-tls", 2) && has("deploy/haproxy.cfg", "server-tls", 4));
  assert.ok(has("src/db/connect.ts", "tls-client", 1) && has("src/db/connect.ts", "tls-client", 2));
});

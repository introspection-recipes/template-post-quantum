#!/usr/bin/env node
// Checks the reader plan: every path prefix belongs to exactly one reader, and
// every file with candidates outside tests is owned by one. Reads
// $OUT/owners.json ({"<area>": ["<path prefix>", ...]}) and
// $OUT/candidates.json; prints problems and exits 1 if there are any.
//
// Usage: owners.mjs <out-dir>

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function clean(prefix) {
  return prefix.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

function within(file, prefix) {
  return prefix === "" || file === prefix || file.startsWith(`${prefix}/`);
}

export function checkOwners(owners, candidates = []) {
  const errors = [];
  const entries = [];
  for (const [area, prefixes] of Object.entries(owners)) {
    if (!Array.isArray(prefixes) || prefixes.length === 0) {
      errors.push(`${area}: give it at least one path prefix`);
      continue;
    }
    for (const raw of prefixes) {
      const prefix = clean(String(raw));
      if (prefix.startsWith("/") || prefix.split("/").includes("..")) {
        errors.push(`${area}: ${JSON.stringify(raw)} is not a path inside the repository`);
      } else {
        entries.push({ area, prefix });
      }
    }
  }
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = entries[i];
      const b = entries[j];
      if (within(a.prefix, b.prefix) || within(b.prefix, a.prefix)) {
        errors.push(`overlap: ${a.area} owns ${a.prefix || "."} and ${b.area} owns ${b.prefix || "."}`);
      }
    }
  }
  const unowned = new Set();
  for (const c of candidates) {
    if (c.test) continue;
    if (!entries.some((e) => within(c.path, e.prefix))) unowned.add(c.path);
  }
  for (const file of [...unowned].sort()) errors.push(`unowned: ${file} has candidates and no reader`);
  return errors;
}

function main(argv) {
  const out = argv[0];
  if (!out) {
    process.stderr.write("usage: owners.mjs <out-dir>\n");
    return 2;
  }
  const owners = JSON.parse(fs.readFileSync(path.join(out, "owners.json"), "utf8"));
  const candidatesFile = path.join(out, "candidates.json");
  const candidates = fs.existsSync(candidatesFile)
    ? JSON.parse(fs.readFileSync(candidatesFile, "utf8")).candidates
    : [];
  const errors = checkOwners(owners, candidates);
  for (const e of errors) process.stdout.write(`${e}\n`);
  if (errors.length === 0) process.stdout.write(`ok: ${Object.keys(owners).length} readers, no overlap, every candidate owned\n`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

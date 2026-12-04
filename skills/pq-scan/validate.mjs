#!/usr/bin/env node
// Checks findings.json. Passing shows the file is well formed and consistent,
// not that a classification is right.
//
// Usage: validate.mjs <findings.json>

import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const FAMILIES = ["RSA", "ECDSA", "EdDSA", "ECDH", "X25519", "X448", "DH", "DSA", "hybrid", "ML-KEM", "ML-DSA", "SLH-DSA", "unknown"];
export const ROLES = ["key_exchange", "signature", "public_key_encryption"];
export const STATUSES = ["vulnerable", "hybrid", "post_quantum", "unknown"];
export const BANDS = ["high", "medium", "low", "info"];
export const VERDICTS = ["confirmed", "unverified"];
export const THREATS = ["harvest_now_decrypt_later", "forgery", "both", "none"];
export const LIFETIMES = ["ephemeral", "short", "months", "years", "unknown"];
export const EVIDENCE = ["code", "local_run", "live", "stated"];
export const REACH = ["internal", "partner", "public", "unknown"];
export const TARGETS = ["enable_hybrid", "add_pq_alongside", "switch_to_pq", "upgrade", "configure", "human_task", "wait"];

const ID = /^F-\d{3}$/;
// A PEM block or a long base64 run has no place in a finding.
const SECRET_SHAPE = /-----BEGIN [A-Z ]+-----|[A-Za-z0-9+/]{40,}={0,2}/;

function oneOf(errors, where, value, allowed) {
  if (!allowed.includes(value)) errors.push(`${where}: ${JSON.stringify(value)} is not one of ${allowed.join(", ")}`);
}

function text(errors, where, value) {
  if (typeof value !== "string" || !value.trim()) errors.push(`${where}: must be a non-empty string`);
}

export function validateFindings(findings) {
  const errors = [];
  if (!Array.isArray(findings)) return ["findings.json must be an array"];
  const ids = new Set();

  findings.forEach((f, i) => {
    const at = `findings[${i}]${f?.id ? ` (${f.id})` : ""}`;
    if (!f || typeof f !== "object") {
      errors.push(`${at}: must be an object`);
      return;
    }
    if (!ID.test(f.id ?? "")) errors.push(`${at}.id: must look like F-001`);
    if (ids.has(f.id)) errors.push(`${at}.id: duplicate`);
    ids.add(f.id);
    text(errors, `${at}.title`, f.title);
    oneOf(errors, `${at}.family`, f.family, FAMILIES);
    text(errors, `${at}.algorithm`, f.algorithm);
    if (f.key_bits !== null && !(Number.isInteger(f.key_bits) && f.key_bits > 0)) errors.push(`${at}.key_bits: integer or null`);
    oneOf(errors, `${at}.role`, f.role, ROLES);
    oneOf(errors, `${at}.status`, f.status, STATUSES);
    oneOf(errors, `${at}.band`, f.band, BANDS);
    oneOf(errors, `${at}.verdict`, f.verdict, VERDICTS);
    if (typeof f.on_by_default !== "boolean") errors.push(`${at}.on_by_default: boolean`);
    oneOf(errors, `${at}.threat`, f.threat, THREATS);
    oneOf(errors, `${at}.lifetime`, f.lifetime, LIFETIMES);
    text(errors, `${at}.trusted_by`, f.trusted_by);
    oneOf(errors, `${at}.reach`, f.reach, REACH);
    oneOf(errors, `${at}.evidence`, f.evidence, EVIDENCE);

    if (!Array.isArray(f.places) || f.places.length === 0) {
      errors.push(`${at}.places: at least one`);
    } else {
      f.places.forEach((p, j) => {
        const pat = `${at}.places[${j}]`;
        if (typeof p?.path !== "string" || !p.path || p.path.startsWith("/") || p.path.split("/").includes("..")) {
          errors.push(`${pat}.path: repository-relative, without ..`);
        }
        if (f.verdict === "confirmed" && !(Number.isInteger(p?.line) && p.line > 0)) errors.push(`${pat}.line: a confirmed finding cites a line`);
      });
    }

    if (!f.target || typeof f.target !== "object") {
      errors.push(`${at}.target: required`);
    } else {
      oneOf(errors, `${at}.target.kind`, f.target.kind, TARGETS);
      text(errors, `${at}.target.summary`, f.target.summary);
    }

    if (f.verdict === "unverified") text(errors, `${at}.check`, f.check);

    const safe = f.status === "hybrid" || f.status === "post_quantum";
    if (safe && f.band !== "info") errors.push(`${at}.band: a hybrid or post-quantum use is info`);
    if (!safe && f.band === "info") errors.push(`${at}.band: info is only for hybrid or post-quantum uses`);
    if (safe && f.threat !== "none") errors.push(`${at}.threat: none for a hybrid or post-quantum use`);
    if (f.band === "high" && !f.on_by_default) errors.push(`${at}.band: high needs on_by_default`);
    if (f.band === "high" && f.verdict !== "confirmed") errors.push(`${at}.band: high needs a confirmed finding`);
    if (f.role === "signature" && f.threat === "harvest_now_decrypt_later") errors.push(`${at}.threat: a signature's threat is forgery`);
    if (f.role !== "signature" && f.threat === "forgery") errors.push(`${at}.threat: forgery is a signature's threat`);
    if (f.evidence === "live" && f.verdict !== "confirmed") errors.push(`${at}.evidence: live evidence is confirmed`);
    if (f.reach !== "internal" && f.target?.kind === "switch_to_pq") errors.push(`${at}.target.kind: switching an outside party is a human_task; propose add_pq_alongside or enable_hybrid`);

    if (SECRET_SHAPE.test(JSON.stringify(f))) errors.push(`${at}: holds a key block or a long encoded value; record where it is, not what it is`);
  });

  return errors;
}

function main(argv) {
  if (!argv[0]) {
    process.stderr.write("usage: validate.mjs <findings.json>\n");
    return 2;
  }
  const errors = validateFindings(JSON.parse(fs.readFileSync(argv[0], "utf8")));
  for (const error of errors) process.stderr.write(`${error}\n`);
  if (errors.length === 0) process.stdout.write(`${argv[0]}: valid\n`);
  return errors.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

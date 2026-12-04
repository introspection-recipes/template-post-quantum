#!/usr/bin/env node
// First pass over a source tree: lists places that may use public-key
// cryptography. A candidate is a place to read, never a finding. It records
// path, line and pattern only, never the text of a line, so its output holds
// no source and no secret.
//
// Usage: scan.mjs <repo-dir> --out <candidates.json> [--exclude <path-prefix> ...]

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([
  ".git", "node_modules", "vendor", "third_party", "dist", "build", "target",
  ".venv", "venv", "__pycache__", ".next", ".turbo", "coverage", ".terraform", ".pq",
]);

// Files that usually hold secrets are never opened.
const SECRET_FILE = [
  /^\.env(\..*)?$/, /\.tfvars$/, /\.tfstate(\.backup)?$/, /^id_(rsa|dsa|ecdsa|ed25519)$/,
  /\.(key|p12|pfx|jks|keystore|kdb|gpg|asc)$/, /^credentials(\.json)?$/, /^secrets?\.(json|ya?ml|env|txt|toml)$/i,
];

const TEST_PATH = /(^|\/)(test|tests|__tests__|spec|specs|fixtures?|testdata|examples?)(\/|$)|[._-](test|spec)\.[a-z]+$/i;

const MAX_BYTES = 1024 * 1024;

// family: what the place may use. role: the first guess at its function, which
// the reader confirms. "pq" marks a post-quantum or hybrid use already there.
export const PATTERNS = [
  { id: "rsa", family: "RSA", role: "unknown",
    re: /generateKeyPair(Sync)?\(\s*['"]rsa|RSA\.generate|rsa\.GenerateKey|getInstance\(\s*"RSA|rsa\.generate_private_key|RSA_generate_key|genrsa|-t\s*rsa\b|\bRSA_?(2048|3072|4096)\b|\bRSA-?OAEP\b|PKCS1_OAEP|RSASSA|\brsa-sha(1|256|512)\b/i },
  { id: "ecdsa", family: "ECDSA", role: "signature",
    re: /ecdsa|prime256v1|secp(256|384|521)[rk]1|\bP-(256|384|521)\b|getInstance\(\s*"EC"|ec\.generate_private_key|ECC_NIST_P(256|384|521)|EC_SIGN_P(256|384)/i },
  { id: "eddsa", family: "EdDSA", role: "signature",
    re: /ed25519|ed448|\bEdDSA\b/i },
  { id: "x25519", family: "X25519", role: "key_exchange",
    re: /\bx25519\b|\bx448\b|curve25519/i },
  { id: "ecdh", family: "ECDH", role: "key_exchange",
    re: /createECDH|\bECDH(E|-ES)?\b|ecdh\./ },
  { id: "dh", family: "DH", role: "key_exchange",
    re: /createDiffieHellman|DiffieHellman|\bdhparam\b|ffdhe(2048|3072|4096)|diffie-hellman-group/i },
  { id: "dsa", family: "DSA", role: "signature",
    re: /\bDSA\b|getInstance\(\s*"DSA|ssh-dss/ },
  { id: "jwt-alg", family: "JWT", role: "signature",
    re: /\b(RS|PS|ES)(256|384|512)\b|\bES256K\b|kty['"]?\s*:\s*['"](RSA|EC|OKP)['"]/ },
  { id: "public-key-encryption", family: "PKE", role: "public_key_encryption",
    re: /publicEncrypt|privateDecrypt|openpgp|\bgpg\b.*--encrypt|age-encryption|\bJWE\b|sealed_?box|crypto_box|hpke/i },
  { id: "tls-settings", family: "TLS", role: "key_exchange",
    re: /ssl_ecdh_curve|ssl_ciphers|ssl_protocols|ecdh_curves|ecdhCurve|CurvePreferences|curvePreferences|cipher_suites|tls_minimum_protocol_version|minVersion|MinVersion|SSL_CTX_set1_(groups|curves)|set_ecdh_curve|tls\.Config\{|create_default_context|SSLContext/ },
  // Servers' own TLS settings: PostgreSQL, PgBouncer, Redis and Valkey, MySQL
  // and MariaDB, MongoDB, Apache httpd, HAProxy, openssl.cnf, the JDK, Go, Erlang.
  { id: "server-tls", family: "TLS", role: "key_exchange",
    re: /\bssl_groups\b|\btls_kex\b|^\s*tls-groups\b|\b(client|server)_tls_(sslmode|ecdhcurve|protocols|ciphers)\b|^\s*tls-(port|protocols|ciphers|ciphersuites|auth-clients)\b|\btls_version\b|\btls_ciphersuites\b|\bssl_cipher\b|\bnet\.tls\b|\b(require|prefer|allow)TLS\b|SSLOpenSSLConfCmd|\bSSLCipherSuite\b|ssl-default-(bind|server)-(curves|ciphers|ciphersuites)|^\s*bind\b.*\bcurves\b|^\s*Groups\s*=|jdk\.tls\.namedGroups|tlsmlkem|supported_groups/ },
  // Connections to databases, caches and brokers, and options that skip
  // certificate checks.
  { id: "tls-client", family: "TLS", role: "key_exchange",
    re: /\bsslmode\b|rediss:\/\/|InsecureSkipVerify|rejectUnauthorized\s*:\s*false|CERT_NONE|tlsInsecure|tlsAllowInvalidCertificates|ssl_cert_reqs|NODE_TLS_REJECT_UNAUTHORIZED/ },
  { id: "ssh-settings", family: "SSH", role: "key_exchange",
    re: /KexAlgorithms|HostKeyAlgorithms|PubkeyAcceptedAlgorithms|PubkeyAcceptedKeyTypes|^\s*HostKey\s/ },
  { id: "x509", family: "X509", role: "signature",
    re: /BEGIN CERTIFICATE|CertificateBuilder|x509\.|X509Certificate|keyAlgorithm|ClusterIssuer|cert-manager|signatureAlgorithm|SignatureMethod/ },
  { id: "cert-manager-key", family: "X509", role: "signature",
    re: /^\s*algorithm:\s*(RSA|ECDSA|Ed25519|MLDSA)\b|private-key-algorithm/ },
  { id: "envoy-jwt", family: "JWT", role: "signature",
    re: /jwt_authn|remote_jwks|local_jwks|remoteJWKS|localJWKS|^\s*jwt:\s*$/ },
  { id: "wireguard", family: "WIREGUARD", role: "key_exchange",
    re: /\bwireguard\b|wg-quick|\bwg\s+(genkey|pubkey|set|setconf|syncconf)\b|^\s*\[(Interface|Peer)\]\s*$|^\s*(PublicKey|PresharedKey|AllowedIPs)\s*=|wireguardEnabled|encryption\.type:\s*wireguard/i },
  { id: "kms", family: "KMS", role: "unknown",
    re: /customer_master_key_spec|key_spec|KeySpec|ASYMMETRIC_(SIGN|DECRYPT)|RSA_SIGN_|RSA_DECRYPT_|EC_SIGN_|key_usage\s*=\s*"SIGN_VERIFY"/ },
  { id: "artifact-signing", family: "SIGNING", role: "signature",
    re: /\bcosign\b|sigstore|minisign|signify|notation sign|jarsigner|apksigner|signtool|codesign|gpg\s+--(detach-)?sign|rpmsign|debsign/ },
  { id: "pq", family: "PQ", role: "unknown", pq: true,
    re: /ML-?KEM|mlkem|ML-?DSA|mldsa|SLH-?DSA|slhdsa|X25519MLKEM768|X25519Kyber768|kyber|dilithium|sntrup761|liboqs|\boqs\b|falcon-?(512|1024)|rosenpass|dybervpn|pq_public_key|pq_private_key/i },
];

// A PEM private key, or a WireGuard private key in a wg-quick config.
const PRIVATE_KEY_MARKER = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|^\s*PrivateKey\s*=\s*[A-Za-z0-9+/]{42,43}=\s*$/;

function isSecretFile(name) {
  return SECRET_FILE.some((re) => re.test(name));
}

function isBinary(buffer) {
  const end = Math.min(buffer.length, 8192);
  for (let i = 0; i < end; i += 1) if (buffer[i] === 0) return true;
  return false;
}

function normalizeExclude(prefix) {
  const clean = prefix.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!clean || clean.startsWith("/") || clean.split("/").includes("..")) {
    throw new Error(`--exclude ${JSON.stringify(prefix)}: give a path relative to the repository, without ..`);
  }
  return clean;
}

function isExcluded(rel, excludes) {
  return excludes.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`));
}

// In a git work tree, the files git tracks plus untracked ones it does not
// ignore, so .gitignore (and .git/info/exclude, the global excludes file)
// keeps build output, caches and virtualenvs out. Null outside a work tree.
function gitFiles(root) {
  const result = spawnSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "buffer",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) return null;
  return [...new Set(result.stdout.toString("utf8").split("\0").filter(Boolean))].sort();
}

function* walkGit(root, excludes, files) {
  for (const rel of files) {
    if (isExcluded(rel, excludes)) continue;
    if (rel.split("/").some((part) => SKIP_DIRS.has(part))) continue;
    // A tracked file deleted from the work tree, a symlink or a submodule.
    const stat = fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false });
    if (stat?.isFile()) yield rel;
  }
}

function* walkTree(root, excludes, dir = root) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    const rel = path.relative(root, full).split(path.sep).join("/");
    if (isExcluded(rel, excludes)) continue;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walkTree(root, excludes, full);
    } else if (entry.isFile()) {
      yield rel;
    }
  }
}

function walk(root, excludes) {
  const files = gitFiles(root);
  return files ? walkGit(root, excludes, files) : walkTree(root, excludes);
}

export function scan(root, { exclude = [] } = {}) {
  const excludes = exclude.map(normalizeExclude);
  const candidates = [];
  const skipped = { secret_files: [], private_key_material: [], too_large: 0, binary: 0 };
  let filesScanned = 0;

  for (const rel of walk(root, excludes)) {
    const name = path.basename(rel);
    if (isSecretFile(name)) {
      skipped.secret_files.push(rel);
      continue;
    }
    const full = path.join(root, rel);
    if (fs.statSync(full).size > MAX_BYTES) {
      skipped.too_large += 1;
      continue;
    }
    const buffer = fs.readFileSync(full);
    if (isBinary(buffer)) {
      skipped.binary += 1;
      continue;
    }
    const lines = buffer.toString("utf8").split(/\r?\n/);
    const keyLine = lines.findIndex((line) => PRIVATE_KEY_MARKER.test(line));
    if (keyLine >= 0) {
      skipped.private_key_material.push({ path: rel, line: keyLine + 1 });
      continue;
    }
    filesScanned += 1;
    const test = TEST_PATH.test(rel);
    lines.forEach((line, index) => {
      for (const pattern of PATTERNS) {
        if (!pattern.re.test(line)) continue;
        candidates.push({
          path: rel,
          line: index + 1,
          pattern: pattern.id,
          family: pattern.family,
          role: pattern.role,
          pq: Boolean(pattern.pq),
          test,
        });
      }
    });
  }

  const byPattern = {};
  for (const c of candidates) byPattern[c.pattern] = (byPattern[c.pattern] ?? 0) + 1;
  const byDirectory = {};
  for (const c of candidates) {
    if (c.test) continue;
    const top = c.path.includes("/") ? c.path.slice(0, c.path.indexOf("/")) : ".";
    byDirectory[top] = (byDirectory[top] ?? 0) + 1;
  }

  return {
    schema: "pq-candidates/1",
    files_scanned: filesScanned,
    excluded: excludes,
    counts: { by_pattern: byPattern, by_top_directory: byDirectory },
    skipped,
    candidates,
  };
}

function main(argv) {
  const root = argv[0];
  const outIndex = argv.indexOf("--out");
  if (!root || outIndex < 0 || !argv[outIndex + 1]) {
    process.stderr.write("usage: scan.mjs <repo-dir> --out <candidates.json> [--exclude <path-prefix> ...]\n");
    return 2;
  }
  const exclude = [];
  argv.forEach((arg, i) => {
    if (arg === "--exclude" && argv[i + 1]) exclude.push(argv[i + 1]);
  });
  const result = scan(path.resolve(root), { exclude });
  fs.mkdirSync(path.dirname(argv[outIndex + 1]), { recursive: true });
  fs.writeFileSync(argv[outIndex + 1], `${JSON.stringify(result, null, 2)}\n`);
  const nonTest = result.candidates.filter((c) => !c.test).length;
  process.stdout.write(
    `${result.files_scanned} files, ${result.candidates.length} candidates (${nonTest} outside tests), ` +
      `${result.skipped.private_key_material.length} files with private key material skipped\n`,
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

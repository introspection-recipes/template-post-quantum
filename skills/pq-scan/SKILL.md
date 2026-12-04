---
name: pq-scan
description: "Second step of a post-quantum check: inventory every use of quantum-vulnerable public-key cryptography in the connected repository, classify each by role and threat, band and rank it, and write findings.json and THREATS.md. Read-only. Delegates areas of the code to pqc-reader subagents."
---

# Post-quantum: scan

The scan changes nothing in the repository. It reads, observes what the unchanged code does, and writes only to `$OUT`. It never tests a fix, a proposed configuration, or another repository: that waits for the review. Read `post-quantum-targets` first: it holds the roles, the bands and the targets this step uses.

## 1. Map the code

```sh
node "<this skill's directory>/scan.mjs" "$CHECKOUT" --out "$OUT/candidates.json" [--exclude <prefix> ...]
```

The scanner lists places to read, by path, line and pattern; it never copies a line, and it skips files that usually hold secrets and any file containing a private key. In a git checkout it reads only the files git tracks or would track, so what `.gitignore` ignores (build output, caches, other worktrees) is never scanned. A candidate is never a finding. It misses algorithms chosen by a library default, configuration generated at build time, and anything outside the tree, so a quiet scan proves nothing.

From `counts.by_top_directory` and the repository's layout, list the product's own modules that have candidates. Note any `skipped.private_key_material`: a private key committed to the repository is a finding for the person, recorded by path, and never opened.

## 2. Read the six areas

**First give every path one owner.** Split the repository into path prefixes, one reader each, so no file is read by two readers: lockfiles and manifests to area 4; CI, image definitions, infrastructure and deployment configuration to area 5; client libraries, command-line tools and docs to area 6; and the product's own modules divided among areas 1 to 3 by topic, a whole module to one reader. A module that holds keys, tokens and connections goes to one reader, who reads it for all three. Write `$OUT/owners.json` (`{"1-keys": ["apps/auth", ...], ...}`) and check it:

```sh
node "<this skill's directory>/owners.mjs" "$OUT"
```

It refuses a path two readers own and names every file with candidates outside tests that no reader owns. Fix `owners.json` until it prints `ok`.

Give each area to its own `pqc-reader` subagent, all at once, with: the checkout path and commit, the area, the path prefixes it owns from `owners.json`, and the paths it must not open (the scanner's `skipped` list and `run.json`'s `exclude`). Each reader can only read, and replies with its notes: write each reply to `$OUT/notes/<area>.md` yourself. Without the subagent tool, read the areas yourself, in order, and say so in the report.

1. **Keys and signing.** Every key pair the code generates, loads or publishes, and everything it signs or encrypts to a public key: algorithm and size, where the private key lives, how a verifier selects and trusts the key, whether two keys can be valid at once.
2. **Protocols and tokens.** Each sign-in method, token type, integration and feature that uses public keys, including legacy and compatibility paths, and which key types each accepts.
3. **Transport.** Every listener and outbound connection: who sets the TLS or SSH version, key-exchange groups and trust store, and to what, including connections to databases, caches and brokers (`sslmode`, `rediss://`, driver TLS options). Every VPN or tunnel: WireGuard configurations and the code that writes them, CNI encryption settings, whether each peer has a `PresharedKey` and how it reaches the peer. Every option that skips certificate checks or removes a hybrid group.
4. **Dependencies.** The libraries that connect, authenticate, sign or encrypt for the product, read at the version the lockfile pins: what they negotiate by default, and whether that version offers a hybrid or post-quantum option.
5. **Build, release and deployment.** CI and release workflows, image definitions, infrastructure as code, Helm charts, Docker Compose files, the configuration the product ships for the servers it runs (`postgresql.conf`, `pgbouncer.ini`, `redis.conf` or `valkey.conf`, `my.cnf`, `mongod.conf`, `openssl.cnf`) and proxy configuration (Envoy, Envoy Gateway, nginx, HAProxy, Traefik, Caddy, ingress): package and artifact signing, deploy keys, cert-manager `Certificate` and `Issuer` key algorithms, `SecurityPolicy` `jwt` blocks and the issuers and key sets they trust, `ecdh_curves`, KMS key specs, and the TLS settings a deployment puts in front of the product.
6. **Shipped extras.** Client libraries, command-line tools, browser code, maintenance commands (backup, export, key generation), and the example configuration in the docs compared with the code.

A reader writes one block per observation, most important first: the place with its line, the algorithm and parameters as written, the role, on by default or what turns it on, the lifetime of the key or the data, who trusts the key, any hybrid or post-quantum option already there, and READ (it read the code) or INFERRED.

**Area 7 is yours, only while the readers work, and it stops when they finish.** Use only runtimes, images and `cheap` checks already on the machine (`checks.json`): read versions, and run at most one handshake per listener or client kind. Never build an image, start a stack, install a tool, or search outside the checkout; a probe that fails twice is dropped and its finding stays `unverified`. Within that, find what the unchanged code actually offers: the TLS groups a local listener negotiates (`openssl s_client -connect localhost:<port> -groups X25519MLKEM768` and without), what the runtime's TLS client offers by default, and the algorithm of keys it generates. This is evidence `local_run`. It shows what the code does, not what the organization's deployment does.

Nothing reaches outside the sandbox but the Git host and the package registries the sandbox already allows. No probes of the organization's live systems.

## 3. Merge into findings

One finding per distinct fact, listing every place it holds. Two observations are separate findings only when they differ in the key, the role, the code or setting that makes the choice, or the band. Ten connections taking the same library default are one finding with ten places. Before banding, ask of each finding whether it states something no other one does; a list much longer than about 50 for one repository still has duplicates.

For each finding, from the readers' notes and your own reading:

- **role** and **threat**: `harvest_now_decrypt_later` for key exchange and public-key encryption, `forgery` for signatures, `none` for a hybrid or post-quantum use.
- **trusted_by**: what falls if this key is broken, and what stays isolated. A key several systems trust (a private CA, a single sign-on signing key, a release key, a shared token key) ranks above the same use in one system.
- **reach**: `internal` when the organization runs every party to the connection or token, `partner` or `public` when an outside party is one of them, `unknown` otherwise. Decide it from who connects, not where the code lives.
- **band**, by `post-quantum-targets`. **verdict** `confirmed` when you or a reader read it at the pinned commit; `unverified` with a `check` that settles it otherwise.
- **target**: the kind of change from `post-quantum-targets`, in one sentence, naming a blocker only when the pinned versions already show one; whether the target is reachable is checked after approval.

Write `$OUT/findings.json` in rank order, ids `F-001` upward, then:

```sh
node "<this skill's directory>/validate.mjs" "$OUT/findings.json"
```

Fix every error it reports. Then re-open the cited line of the top ten findings yourself, and back every "not present" statement with the search that shows it.

```json
{
  "id": "F-001",
  "title": "Partner exports are encrypted to an ECDH P-256 key",
  "family": "ECDH", "algorithm": "ECDH-ES with P-256", "key_bits": 256,
  "role": "public_key_encryption", "status": "vulnerable",
  "band": "high", "verdict": "confirmed", "on_by_default": true,
  "threat": "harvest_now_decrypt_later", "lifetime": "years",
  "trusted_by": "Every partner that receives exports; the key is published in the partner guide",
  "reach": "partner",
  "places": [{ "path": "src/exports/envelope.ts", "line": 41 }],
  "evidence": "code",
  "target": { "kind": "wait", "summary": "JWE has no standard ML-KEM mode yet; make the algorithm configurable now", "blocker": "No ML-KEM JWE profile in the installed library" }
}
```

## 4. Write the threats

`$OUT/THREATS.md`, short: one paragraph on the repository's posture; the ranked list as a table (id, band, title, role, threat, confirmed or not); detail only for `high` findings and the top ten, each with what an attacker gains, from when, and for how long; then what was not covered and why (the paths `run.json` excludes, areas skipped, the scanner's limits, no live observation). It names places by path and line and never quotes code.

## Done when

`findings.json` passes the validator, `THREATS.md` agrees with it, and every module on the map has a finding or a stated reason it has none. Next is `pq-review`.

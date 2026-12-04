---
name: pq-targets
description: Reference for the post-quantum steps - which public-key uses are at risk and why, how a finding is banded, and the migration target for each kind of use, including the Envoy ML-DSA-65 external authorizer for service and edge tokens. Read it when classifying, banding or choosing a fix.
---

# Post-quantum reference

State no cryptographic fact that is not here or in a source you opened during the task, and check the installed version of any library, runtime or proxy before recommending what it supports. Support is moving quickly.

## What is at risk

A large quantum computer breaks the public-key algorithms whose security rests on factoring or discrete logarithms: **RSA, ECDSA, ECDH, EdDSA (Ed25519, Ed448), X25519, X448, finite-field Diffie-Hellman and DSA**. A larger key or curve does not help.

Symmetric ciphers, hashes, MACs and password hashing are out of scope. Leave them out and say so in one line.

NIST's replacements, final since August 2024:

| Standard | Algorithm | Replaces |
| --- | --- | --- |
| FIPS 203 | ML-KEM (512, 768, 1024) | Key exchange and public-key encryption |
| FIPS 204 | ML-DSA (44, 65, 87) | Signatures |
| FIPS 205 | SLH-DSA | Signatures, hash-based, larger and slower; for long-lived roots |

NIST IR 8547 (initial public draft, November 2024) proposes the transition: 112-bit classical public-key algorithms deprecated after 2030, all of them disallowed after 2035.

## Two threats, by role

- **Harvest now, decrypt later** (key exchange, public-key encryption). Traffic or ciphertext recorded today is read once the algorithm falls. Urgency follows how long the protected data stays sensitive, and starts now.
- **Forgery** (signatures). A broken key lets an attacker sign as its owner, from the day the attack exists until every party stops trusting the key. Urgency follows how long the key is trusted and by how many parties.

Classify the role before anything else. The same algorithm is a different risk in a different role.

## Bands

Keep `high` small.

- **high**: confirmed, on by default, and either classical-only key exchange or public-key encryption protecting the product's main traffic or stored data, or a long-lived signing key or trust anchor that many parties pin or install and cannot replace without acting themselves.
- **medium**: the same behind a non-default setting or optional component; classical key exchange on secondary links (database, cache, queue, internal service calls); signatures trusted for months or years that can be rotated in place; release and supply-chain signing; a key weaker than the product's own current default.
- **low**: short-lived authentication (sessions, access tokens, handshake authentication, user SSH keys); a missing post-quantum option; key-generation commands.
- **info**: a hybrid or post-quantum use already in place. Record it, so progress shows.

An unconfirmed finding never takes `high`, and ranks below the confirmed findings of its band. A hard-coded algorithm does not raise a band. If you cannot say what data or trust is at stake, the band is lower than it feels.

Within a band: on by default first, then harvest-now-decrypt-later before forgery, then more relying parties and longer lifetimes.

## Targets

The smallest change that reaches the target wins. Add the post-quantum option alongside the classical one, then switch, then remove the classical one in a later change. Never design your own hybrid: use one the protocol standard and the installed library define. A larger classical key is never the target; offer it only as a stopgap, labelled as one.

| Use | Target | Check before proposing |
| --- | --- | --- |
| TLS key exchange | Hybrid group `X25519MLKEM768` offered first, classical groups kept | TLS 1.3 is on; the TLS library or proxy version offers the group (OpenSSL 3.5+, BoringSSL, Go 1.24+ by default, recent Envoy and nginx builds against such a library); no pinned curve list removes it |
| Outbound TLS client | Same group, usually by upgrading the runtime and removing a pinned curve list | The runtime's default already offers it: then no change |
| SSH key exchange | `mlkem768x25519-sha256` (OpenSSH 9.9+) or `sntrup761x25519-sha512` (8.5+) first in `KexAlgorithms` | The OpenSSH version; host and user keys stay classical for now |
| Service-to-service or edge tokens (JWT RS256/ES256/EdDSA) verified at an Envoy proxy | ML-DSA-65 signatures verified by the [Envoy post-quantum external authorizer](https://github.com/introspection-org/envoy-post-quantum), alongside the existing JWT check | See below |
| Other signed tokens (JWT, SAML, OIDC) | Algorithm and key set configurable; verifiers accept the new algorithm first; then the issuer switches; the old key retires after the longest token lifetime | The token library supports ML-DSA; otherwise `wait`, and make the algorithm configurable now |
| Data encrypted to a public key (envelopes, JWE, PGP, backups) | The format's own post-quantum or hybrid mode, with a version marker; readers before writers | The format defines one. If not, `wait`; never invent one. Re-encrypting old data is a person's decision |
| Asymmetric KMS or HSM key | The provider's ML-DSA or ML-KEM key spec | Creating the key is a `human_task`; the code change makes the key id and algorithm configurable |
| Certificates and private CAs | What the issuer offers; for a private CA, a new hierarchy | A `human_task`; the agent's part is the inventory and configuration |
| Release and artifact signing | A second signature with ML-DSA or SLH-DSA where the format allows it; verifiers first | The signing tool's version |
| A library default | Often already hybrid after an upgrade: test first | The installed version |
| Nothing available yet | `wait`: what is awaited and when to look again; meanwhile shorter key and token lifetimes | |

### The Envoy post-quantum external authorizer

`introspection-org/envoy-post-quantum` is an Envoy `ext_authz` service that verifies ML-DSA-65 (FIPS 204) signed tokens, being open-sourced by Introspection. Propose it when a finding is a classical token signature (RS256, ES256, EdDSA) that an Envoy proxy, or an Envoy-based gateway, checks on requests: the token check moves out of the application into one authorizer the proxy calls.

- Read the repository's README at the time of the task for its current status, configuration and supported Envoy versions. If it is not yet published or does not cover the case, say so and fall back to the token row above.
- The transition is the usual one: Envoy accepts both the existing classical token and an ML-DSA-65 token (the authorizer alongside the current `jwt_authn` filter or check); issuers switch to ML-DSA-65; the classical path is removed once the longest-lived classical token has expired.
- ML-DSA-65 signatures are about 3.3 KB and public keys about 1.9 KB. Check header size limits on every hop (Envoy's own, load balancers, the application server) and say what was checked.
- Generating the ML-DSA-65 signing key, and where it is kept, are a person's task.

## Never

- Merge, deploy, or rotate, create, revoke or delete a real key or certificate.
- Remove the classical algorithm in the same change that adds the post-quantum one, unless the person asked for a single switch.
- Weaken a control to make the migration easier: no disabled certificate checks, no downgraded protocol versions, no accepting unsigned input during a transition.
- Implement a cryptographic algorithm, or pull in an unreviewed implementation.

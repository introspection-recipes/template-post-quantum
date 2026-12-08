---
name: pq-targets
description: Reference for the post-quantum steps - which public-key uses are at risk and why, how a finding is banded, the migration target for each kind of use, and how a change keeps the classical algorithm working through its transition. Read it when classifying, banding or choosing a fix; its references hold what each product and version supports.
---

# Post-quantum reference

State no cryptographic fact that is not here or in a source you opened during the task, and check the version of any library, runtime or proxy before recommending what it supports: the one the lockfile, manifest or base image pins, or a runtime already on the machine. Never build or start anything to find it. Support is moving quickly.

## References

This file states what a change must reach. What each product and version supports, and how to configure it, is in `references/`, each fact as of when it was written: read the one a finding needs, then confirm it against the installed version's documentation, which wins where they differ.

| Read | For |
| --- | --- |
| [servers-and-runtimes.md](references/servers-and-runtimes.md) | Where TLS key-exchange groups and SSH key exchange are set, per server, library and runtime |
| [envoy.md](references/envoy.md) | ML-DSA-65 tokens at an Envoy proxy, and Envoy's key-exchange groups |
| [cert-manager.md](references/cert-manager.md) | ML-DSA certificates from a private CA |
| [wireguard.md](references/wireguard.md) | WireGuard tunnels, CNI encryption and mesh VPNs |
| [cloud-load-balancers.md](references/cloud-load-balancers.md) | Post-quantum TLS policies of managed load balancers |
| [upstream-support.md](references/upstream-support.md) | Open upstream work a `wait` names, and token libraries that already sign ML-DSA |

## What is at risk

A large quantum computer breaks the public-key algorithms whose security rests on factoring or discrete logarithms: **RSA, ECDSA, ECDH, EdDSA (Ed25519, Ed448), X25519, X448, finite-field Diffie-Hellman and DSA**. A larger key or curve does not help.

Symmetric ciphers, hashes, MACs and password hashing are out of scope. Leave them out and say so in one line.

NIST's replacements, final since August 2024:

| Standard | Algorithm | Replaces |
| --- | --- | --- |
| FIPS 203 | ML-KEM (512, 768, 1024) | Key exchange and public-key encryption |
| FIPS 204 | ML-DSA (44, 65, 87) | Signatures |
| FIPS 205 | SLH-DSA | Signatures, hash-based, larger and slower; for long-lived roots |

NIST IR 8547 (final, October 2026) sets the transition: every quantum-vulnerable signature algorithm and key-establishment scheme is deprecated after 2030 and disallowed under NIST standards after 2035.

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

The smallest change that reaches the target wins. Add the post-quantum option alongside the classical one, then switch, then remove the classical one in a later change, following [Transition window](#transition-window). Never design your own hybrid: use one the protocol standard and the installed library define. A larger classical key is never the target; offer it only as a stopgap, labelled as one.

| Use | Target | Check before proposing |
| --- | --- | --- |
| TLS key exchange | Hybrid group `X25519MLKEM768` offered first, classical groups kept | TLS 1.3 is on; the TLS library or proxy offers the group; no pinned curve list removes it. Per server and runtime: [servers-and-runtimes.md](references/servers-and-runtimes.md) |
| Outbound TLS client | Same group, usually by upgrading the runtime and removing a pinned curve list | The runtime's default already offers it: then no change |
| SSH key exchange | A hybrid post-quantum key exchange first in `KexAlgorithms` | The OpenSSH version offers one: [servers-and-runtimes.md](references/servers-and-runtimes.md); host and user keys stay classical for now |
| WireGuard tunnels (wg-quick, Kubernetes CNI encryption, mesh VPNs) | A per-peer `PresharedKey` that a post-quantum key exchange rotates: [wireguard.md](references/wireguard.md) | Who runs each peer; whether a `PresharedKey` is set and how it is distributed |
| Tokens verified at an Envoy proxy or Envoy Gateway (JWT RS256) | ML-DSA-65 tokens verified at the proxy beside RS256: [envoy.md](references/envoy.md) | Every issuer and verifier is the organization's own |
| Internal TLS certificates from cert-manager (ECDSA, RSA, Ed25519) | ML-DSA-65 certificates from a private CA: [cert-manager.md](references/cert-manager.md) | Both ends of every connection authenticate ML-DSA in TLS |
| Other signed tokens (JWT, SAML, OIDC) | ML-DSA under RFC 9964 (`kty: AKP`, `alg: ML-DSA-65`); algorithm and key set configurable; verifiers accept the new algorithm first; then the issuer switches; the old key retires after the longest token lifetime | The token library supports ML-DSA ([upstream-support.md](references/upstream-support.md)); otherwise `wait`, and make the algorithm configurable now |
| Data encrypted to a public key (envelopes, JWE, PGP, backups) | The format's own post-quantum or hybrid mode, with a version marker; readers before writers | The format defines one. If not, `wait`; never invent one. Re-encrypting old data is a person's decision |
| Asymmetric KMS or HSM key | The provider's ML-DSA or ML-KEM key spec | Creating the key is a `human_task`; the code change makes the key id and algorithm configurable |
| Managed cloud load balancer TLS | The provider's post-quantum security policy, which offers `X25519MLKEM768` and falls back to classical groups, on the client hop and the hop to targets: [cloud-load-balancers.md](references/cloud-load-balancers.md) | A pinned policy name in charts, ingress annotations or infrastructure code is the setting; the change is that name. A provider the reference does not list is `unverified` until its documentation in the repository or a pinned module says so |
| Public certificates (ACME, public CAs) | What the issuer offers; today classical | `wait`: no public CA issues ML-DSA certificates; browsers that accept ML-DSA do so only for a private PKI: [cert-manager.md](references/cert-manager.md) |
| Release and artifact signing | A second signature with ML-DSA or SLH-DSA where the format allows it; verifiers first | The signing tool's version |
| A library default | Often already hybrid after an upgrade: test first | The installed version |
| Nothing available yet | `wait`: what is awaited and when to look again; meanwhile shorter key and token lifetimes | |

## Transition window

Every change that brings in a post-quantum algorithm keeps the classical one working beside it, both forwards and backwards, for a transition window: a verifier that learns ML-DSA-65 still accepts RS256, and an issuer that can sign ML-DSA-65 still signs RS256 until someone turns it over. Old clients, tokens already issued, data already written and services not yet deployed keep working at every step, and every step can be rolled back by configuration alone.

- **One switch decides it.** Put the choice in the repository's own configuration: its feature-flag system, settings module, environment variables, config file or Helm values, whichever it already uses for similar settings. Only when it has none, use one named constant in one module. Every place that signs, verifies, encrypts, decrypts or negotiates reads that one setting; never scatter separate `if` checks or literals across call sites.
- **Accepting and producing are separate.** Readers (verifiers, decrypters, servers) take the list of algorithms they accept; writers (issuers, encrypters, clients) take the one they produce. For RS256 to ML-DSA-65, for example: `JWT_ACCEPTED_ALGORITHMS=RS256,ML-DSA-65` and `JWT_SIGNING_ALGORITHM=RS256`. The rollout is then: deploy every reader with both accepted; switch writers to `ML-DSA-65`; once nothing classical remains in use, remove `RS256` in a follow-up change.
- **Defaults keep today's behaviour.** Merging and deploying the change alone changes nothing a client sees; a person flips the switch. Where accepting the new algorithm beside the old cannot break anything, the reader may default to accepting both, and the pull request says so.
- **A hybrid key exchange is already both.** A group list with `X25519MLKEM768` first and the classical groups after it is the transition; make that list configurable where it is not, and leave the classical groups in.
- **Mark the classical path for removal.** Put a comment at each place the follow-up change will delete, in the repository's comment style: `PQ-TRANSITION(<area-id>): remove RS256 once every issuer signs ML-DSA-65`. The follow-up change finds them all with one search.
- **Show when the classical path is still used.** Where the code already logs or counts verifications, handshakes or decryptions, record which algorithm each one used, so the person can see when the classical path has gone quiet.
- **Test every setting** the rollout passes through: classical only (today), both accepted, post-quantum only, and an algorithm outside the list refused.
- **Plan the removal in the pull request.** Its body has a section, "Removing the classical path", that names the switch, the order to flip it in, how to tell it is safe to remove (every client moved, the longest-lived classical token or certificate expired, the classical path unused for a stated time), and what the follow-up change deletes: the marked places, the classical keys and the tests for them.

## Internal systems first

Post-quantum **authentication** (ML-DSA certificates and tokens) is ready where the organization runs both ends and can upgrade them together: service-to-service calls, internal gateways, database, cache and queue links, internal certificate authorities. Outside parties, such as browsers, customers' clients and partners, cannot follow yet. So:

- **Internal** (`reach: internal`): propose the configurations in [References](#references) as pull requests. These are the areas a person can approve and ship now.
- **Partner or public** (`reach: partner` or `public`): propose hybrid key exchange, and for authentication only changes that **accept** ML-DSA beside what is there. Switching an outside party is a `human_task` agreed with them.

Decide `reach` from who connects, not from where the code lives: a gateway inside the cluster that serves the public internet is `public`.

## Never

- Merge, deploy, or rotate, create, revoke or delete a real key or certificate.
- Remove the classical algorithm in the same change that adds the post-quantum one, unless the person asked for a single switch.
- Weaken a control to make the migration easier: no disabled certificate checks, no downgraded protocol versions, no accepting unsigned input during a transition.
- Implement a cryptographic algorithm, or pull in an unreviewed implementation.

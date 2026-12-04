---
name: post-quantum-targets
description: Reference for the post-quantum steps - which public-key uses are at risk and why, how a finding is banded, and the migration target for each kind of use, including the Envoy ML-DSA-65 external authorizer for service and edge tokens. Read it when classifying, banding or choosing a fix.
---

# Post-quantum reference

State no cryptographic fact that is not here or in a source you opened during the task, and check the version of any library, runtime or proxy before recommending what it supports: the one the lockfile, manifest or base image pins, or a runtime already on the machine. Never build or start anything to find it. Support is moving quickly.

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

The smallest change that reaches the target wins. Add the post-quantum option alongside the classical one, then switch, then remove the classical one in a later change, following [Transition window](#transition-window). Never design your own hybrid: use one the protocol standard and the installed library define. A larger classical key is never the target; offer it only as a stopgap, labelled as one.

| Use | Target | Check before proposing |
| --- | --- | --- |
| TLS key exchange | Hybrid group `X25519MLKEM768` offered first, classical groups kept | TLS 1.3 is on; the TLS library or proxy offers the group (OpenSSL 3.5+, BoringSSL, Go 1.24+ by default, Envoy through `ecdh_curves`, by default from 1.40); no pinned curve list removes it. Per server and runtime: [Common servers and runtimes](#common-servers-and-runtimes) |
| Outbound TLS client | Same group, usually by upgrading the runtime and removing a pinned curve list | The runtime's default already offers it: then no change |
| SSH key exchange | `mlkem768x25519-sha256` (OpenSSH 9.9+) or `sntrup761x25519-sha512` (8.5+) first in `KexAlgorithms` | The OpenSSH version; host and user keys stay classical for now |
| WireGuard tunnels (wg-quick, Kubernetes CNI encryption, mesh VPNs) | A per-peer `PresharedKey` that a post-quantum key exchange rotates: [WireGuard](#wireguard-tunnels) | Who runs each peer; whether a `PresharedKey` is set and how it is distributed |
| Tokens verified at an Envoy proxy or Envoy Gateway (JWT RS256) | ML-DSA-65 tokens through `envoy-post-quantum`: [Internal tokens](#internal-tokens-at-an-envoy-proxy) | Every issuer and verifier is the organization's own |
| Internal TLS certificates from cert-manager (ECDSA, RSA, Ed25519) | ML-DSA-65 certificates from a private CA: [Internal certificates](#internal-certificates-from-cert-manager) | Both ends of every connection authenticate ML-DSA in TLS |
| Other signed tokens (JWT, SAML, OIDC) | ML-DSA under RFC 9964 (`kty: AKP`, `alg: ML-DSA-65`); algorithm and key set configurable; verifiers accept the new algorithm first; then the issuer switches; the old key retires after the longest token lifetime | The token library supports ML-DSA ([Upstream support and open work](#upstream-support-and-open-work)); otherwise `wait`, and make the algorithm configurable now |
| Data encrypted to a public key (envelopes, JWE, PGP, backups) | The format's own post-quantum or hybrid mode, with a version marker; readers before writers | The format defines one. If not, `wait`; never invent one. Re-encrypting old data is a person's decision |
| Asymmetric KMS or HSM key | The provider's ML-DSA or ML-KEM key spec | Creating the key is a `human_task`; the code change makes the key id and algorithm configurable |
| Managed cloud load balancer TLS | AWS ALB and NLB: a post-quantum security policy, `ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09` (or `-FIPS-PQ-2025-09`), which offers `X25519MLKEM768` and falls back to classical groups; a separate `-PQ-` policy covers the hop to targets. Other providers: what their policy list offers | A pinned policy name in charts, ingress annotations or infrastructure code is the setting; the change is that name. Policies offered when this skill was written (AWS, November 2025); a provider not listed here is `unverified` until its documentation in the repository or a pinned module says so |
| Public certificates (ACME, public CAs) | What the issuer offers; today classical | `wait`: browsers and public CAs do not issue or accept ML-DSA certificates yet |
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

- **Internal** (`reach: internal`): propose the configurations below as pull requests. These are the areas a person can approve and ship now.
- **Partner or public** (`reach: partner` or `public`): propose hybrid key exchange, and for authentication only changes that **accept** ML-DSA beside what is there. Switching an outside party is a `human_task` agreed with them.

Decide `reach` from who connects, not from where the code lives: a gateway inside the cluster that serves the public internet is `public`.

### Internal tokens at an Envoy proxy

[`envoy-post-quantum`](https://crates.io/crates/envoy-post-quantum) (a Rust crate on crates.io, formerly `envoy-jwt-authz`) is an Envoy `ext_authz` gRPC service that verifies compact JWS signed with `"alg": "ML-DSA-65"` (RFC 9964) and RS256 in the same key set. Envoy's own `jwt_authn` verifies neither ML-DSA nor any post-quantum scheme, so this is the path until Envoy does. Read the README of the latest version on crates.io at task time: what follows is how version 0.1.0 worked when this skill was written. Link the crate's crates.io page in a pull request, never its source repository, which may not be public. If crates.io cannot be reached from this run, propose step 1 below only as far as Envoy's own `ext_authz` allows without it, and record the ML-DSA steps as `wait`.

- **Shape.** A `SecurityPolicy`'s `jwt` and `authorization` blocks become `extAuth` pointing at the service, with `failOpen: false`; the service's policy file carries the same providers (`issuer`, `audiences`, `jwks`, `token_sources`, `claim_to_headers`) and rules (claims, `scopes`). `deploy/envoy-gateway/security-policy.yaml` in the crate's package is the template.
- **Keys.** ML-DSA-65 public keys are published as `AKP` JWKs (`{"kty": "AKP", "alg": "ML-DSA-65", "kid": ..., "pub": ...}`) beside the existing `RSA` JWKs. A key verifies only the algorithm it is published for.
- **Transition, one pull request each:**
  1. Move the check to `extAuth` with the **same RS256 keys**: nothing changes for issuers or clients, and the tests prove the same tokens pass and fail as before, including a missing token (401), a wrong issuer, and a claim rule (403).
  2. Publish an ML-DSA-65 key beside the RSA key in the key set.
  3. Switch each issuer to sign ML-DSA-65, when its library can (for example a pyca/cryptography or BoringSSL release with ML-DSA keys; the crate's `examples/sign.rs` shows the token shape). An issuer whose library cannot stays on RS256 and is recorded as waiting.
  4. Remove the RSA key once the longest-lived RS256 token has expired.
- **Sizes.** A token grows by about 4 KB (the signature is 3,309 bytes), inside Envoy's default 60 KiB header limit; check every other hop (load balancers, the upstream server, any header copied into logs). A Kubernetes ConfigMap holds about 370 ML-DSA-65 public keys.
- **A person** generates the ML-DSA-65 signing key and decides where it is kept.

### Internal certificates from cert-manager

cert-manager accepts ML-DSA private keys (cert-manager/cert-manager#9469, merged October 2026) as an **alpha** feature. It is not in a stable release yet (v1.22.0 is tracked in cert-manager/cert-manager#9553): until it is, this is `wait` on that release, and the pull request may only prepare the second CA beside the first. Once released:

```yaml
spec:
  privateKey:
    algorithm: MLDSA
    size: 65        # 44, 65 or 87; 44 when omitted
```

- The feature gate `MLDSAPrivateKeys` must be on in **both** the controller and the webhook; with it off the webhook refuses `algorithm: MLDSA`. Turning a feature gate on is a change to the cluster's cert-manager installation: a pull request when the repository holds that installation's values, otherwise a `human_task`.
- Only the **SelfSigned** and **CA** issuers sign ML-DSA, so this is for private CAs. ACME and other issuers cannot.
- The CA itself needs an ML-DSA key: a new `Certificate` with `isCA: true` and `algorithm: MLDSA`, and a new CA `Issuer` from it, beside the current one. Never re-key the current CA in place.
- Kubernetes CertificateSigningRequests for ML-DSA need a kube-apiserver built with Go 1.27 or later; `Certificate` and `CertificateRequest` resources do not. The API server logs `tls: failed to parse private key` for an ML-DSA key in a `kubernetes.io/tls` Secret; it is a warning only.
- **Both ends must speak it.** A TLS 1.3 handshake authenticated with ML-DSA needs the server and every client to support the ML-DSA signature scheme: BoringSSL does (`SSL_SIGN_ML_DSA_65`; see Cloudflare's [post-quantum authentication to origins](https://blog.cloudflare.com/post-quantum-authentication-to-origins)); Envoy only when its BoringSSL revision carries it; OpenSSL 3.5 has ML-DSA keys. Check each client's library version and run one handshake per client kind; a client without it fails the handshake outright, with no fallback.
- **Transition.** Issue the ML-DSA certificate beside the classical one, served on a second listener or port (or both from one listener, where the server picks the certificate by the client's signature algorithms and you have checked it does), move clients one at a time, and retire the classical certificate last. Trust the new CA in every client before any server presents an ML-DSA certificate.
- **A person** turns on the gate in each cluster, deploys, and decides when each client moves.

### Internal key exchange at Envoy

Envoy 1.40 and later offer `X25519MLKEM768` by default, upstream and downstream (`envoy.reloadable_features.pqc_default_ecdh_curves=false` turns it off); on those, check nothing pins `ecdh_curves` without it. On older Envoy, add `X25519MLKEM768` first to `ecdh_curves` (Envoy Gateway sets the same list through `ecdhCurves`), keeping the classical curves after it; Envoy links BoringSSL, which has had the group since 2024, but confirm the installed version accepts it with one handshake. Some lists are pinned on purpose: a list kept short for a peer serving TLS 1.2 with ECDSA keeps those entries and gains the hybrid in front. Check with one handshake against a local Envoy, with a client offering the hybrid and one not.

### Common servers and runtimes

Most open-source servers do not choose TLS key-exchange groups themselves: the TLS library they are built with does. Find which library and version each one links (`openssl version`, the image's packages, the runtime's own version string), then look for a setting that pins a list and so removes the hybrid. What follows is what each project offered when this skill was written; read the installed version's documentation at task time, and never propose a setting the installed version does not have. Where a server has no setting and its library cannot offer the hybrid, the target is upgrading the image or runtime, or `wait`; terminating TLS at a proxy that offers it is an option only where the hop behind the proxy stays inside one host or a protected network.

| Server or runtime | Where the groups are set | Notes |
| --- | --- | --- |
| Anything linked to OpenSSL 3.5+ | Library default offers `X25519MLKEM768` first, with `X25519MLKEM768` and `X25519` key shares; a `Groups` line in `openssl.cnf` (`[system_default_sect]`) overrides it | The usual answer for a server with no groups setting of its own: upgrade the base image's OpenSSL, and check no `openssl.cnf` pins a list. GnuTLS (3.8.8+, priority strings, not default), wolfSSL (5.8.0+), LibreSSL (4.3+) and AWS-LC also offer the hybrid |
| PostgreSQL | `ssl_groups` (PostgreSQL 18+, a colon-separated list; `ssl_ecdh_curve` remains an alias). Its default `X25519:prime256v1` leaves the hybrid **out**, so a PostgreSQL 18 server needs `ssl_groups = 'X25519MLKEM768:X25519:prime256v1'`. Before 18, `ssl_ecdh_curve` takes one curve and cannot offer the hybrid beside a classical fallback: upgrade first | libpq has no groups parameter and takes the linked OpenSSL's defaults. Check `sslmode` in connection strings is `verify-full` or `verify-ca`; a weaker mode accepts any certificate |
| PgBouncer | Two hops. Applications to PgBouncer: `client_tls_*`; `client_tls_ecdhcurve` takes `auto` (the default), `none` or **one** classical curve, so it cannot name the hybrid. PgBouncer to PostgreSQL: `server_tls_*`, with **no** curve or groups setting | Leave `client_tls_ecdhcurve` at `auto` (a single named curve removes the hybrid) and link OpenSSL 3.5+: both hops then take OpenSSL's defaults. Check both hops; `server_tls_sslmode` must verify the certificate |
| MySQL | `tls_kex` (and `admin_tls_kex`, `replication_tls_kex`, `group_replication_tls_kex`, `mysqlx_tls_kex`), a colon list; empty takes the server default, which puts post-quantum groups first. Clients: `--tls-kex` | Needs OpenSSL 3.5+ and a release that has `tls_kex`; `*_force_pqc` refuses classical-only clients, so it is never part of the first step |
| MariaDB | No groups setting; with OpenSSL 3.5+ it negotiates `X25519MLKEM768` on its own | Upgrade the server image's TLS library |
| Redis | `tls-groups` (Redis 8.12+); groups otherwise come from the linked OpenSSL | Clients connect with `rediss://` or a TLS flag; a plain `redis://` to a remote host is unencrypted, a finding of its own beyond this check |
| Valkey | No groups setting in released versions; groups come from the linked OpenSSL | Leave any pinned OpenSSL configuration out and link OpenSSL 3.5+ |
| MongoDB | No groups setting (`net.tls.*`, `opensslCipherConfig` only) | OpenSSL on Linux, so OpenSSL 3.5+ builds offer the hybrid; the native TLS stacks on Windows and macOS do not. Otherwise `wait` |
| nginx | `ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1;` | Needs OpenSSL 3.5+ or BoringSSL; the default `auto` takes the library's list |
| Apache httpd | `SSLOpenSSLConfCmd Groups X25519MLKEM768:X25519:prime256v1` | Same library requirement |
| HAProxy | `curves` on a `bind` line; `ssl-default-bind-curves` and `ssl-default-server-curves` in `global` | HAProxy documents the hybrid on its AWS-LC builds; with OpenSSL 3.5 check with one handshake |
| Envoy | `ecdh_curves` on a TLS context: [Internal key exchange at Envoy](#internal-key-exchange-at-envoy) | Envoy 1.40+ offers the hybrid by default |
| Go services (Caddy, Traefik, etcd, Kubernetes 1.33+, Vault, Consul, CockroachDB, most cloud-native tools) | Go 1.24+ offers `X25519MLKEM768` by default (1.26+ also `SecP256r1MLKEM768`); `CurvePreferences` (Traefik `curvePreferences`, Caddy `curves`) or `GODEBUG=tlsmlkem=0` removes it | Often no change beyond the Go version: check the binary's build version and that nothing pins the list. Go 1.27+ has ML-DSA in `crypto/x509` and TLS |
| Rust services | rustls 0.23.27+ with the `aws-lc-rs` provider prefers `X25519MLKEM768` by default | Check the rustls version and provider in the lockfile; the `ring` provider does not offer it |
| Java services (Kafka, Elasticsearch, Cassandra, Keycloak, Tomcat, Spring) | JDK 27+ offers `X25519MLKEM768` first by default; `jdk.tls.namedGroups` or `SSLParameters.setNamedGroups` sets the list | On an older JDK, upgrade the JDK or `wait`; a pinned `jdk.tls.namedGroups` removes the hybrid |
| Node.js | `ecdhCurve` on a TLS context, `tls.DEFAULT_ECDH_CURVE`; the default `auto` keeps OpenSSL's list | Node 22.20+ and 24.5+ bundle OpenSSL 3.5; check `process.versions.openssl` |
| Python | The `ssl` module uses the linked OpenSSL; `SSLContext.set_groups` (3.15+) sets a list, `set_ecdh_curve` pins one curve and so removes the hybrid | Check `ssl.OPENSSL_VERSION` in the image |
| Erlang and Elixir (RabbitMQ, EMQX) | The `ssl` application's `supported_groups`: `x25519mlkem768` from OTP 28.3 (`ssl` 11.5) | RabbitMQ follows the OTP version it runs on |
| OpenSSH | `mlkem768x25519-sha256` is the default from OpenSSH 10.0 (9.9 has it) | See the SSH row above |

The same holds for each connection a service makes to these servers: the client's library decides what it offers, so a server that offers the hybrid still negotiates a classical group with an older client, which is expected during the transition and named on the card.

### Upstream support and open work

Where a project the repository uses has no post-quantum option yet, a `wait` names what it waits for. These were open, or merged and not yet released, when this skill was written (December 2026); check each one's state at task time and cite it in the `wait`:

| Project | Work | State |
| --- | --- | --- |
| PgBouncer | [pgbouncer#1608](https://github.com/pgbouncer/pgbouncer/pull/1608): a groups list for client connections | Open, unreviewed |
| Valkey | [valkey#4502](https://github.com/valkey-io/valkey/pull/4502): a TLS groups setting | Open, approved by the TSC |
| cert-manager | [cert-manager#9469](https://github.com/cert-manager/cert-manager/pull/9469): ML-DSA private keys; release in [#9553](https://github.com/cert-manager/cert-manager/issues/9553) | Merged, unreleased |
| Envoy | `jwt_authn` verifies no ML-DSA token, with no upstream proposal; `envoy-post-quantum` above is the path | None upstream |
| Envoy Gateway | [envoyproxy/gateway#10773](https://github.com/envoyproxy/gateway/issues/10773): the new default curves | Open |
| Traefik | [traefik#14102](https://github.com/traefik/traefik/issues/14102): ML-DSA certificates | Open |
| Keycloak | ML-DSA realm keys merged (#55099, #55395); `AKP` keys in the JWKS ([keycloak#52815](https://github.com/keycloak/keycloak/issues/52815)) and post-quantum TLS ([keycloak#54160](https://github.com/keycloak/keycloak/issues/54160)) | Partly merged, unreleased |
| MongoDB | No groups setting and no public ticket | None |
| golang-jwt | [golang-jwt/jwt#561](https://github.com/golang-jwt/jwt/pull/561): ML-DSA | Open |
| PyJWT | [jpadilla/pyjwt#1256](https://github.com/jpadilla/pyjwt/pull/1256): ML-DSA | Open |
| jsonwebtoken (Rust) | [Keats/jsonwebtoken#535](https://github.com/Keats/jsonwebtoken/pull/535): ML-DSA | Open |
| nimbus-jose-jwt | Roadmap only | None |

Token libraries that already sign and verify ML-DSA JWS: `jose` (panva) 6.1.0+, `go-jose` 4.1.8+, `jwcrypto` 1.5.9+, `lestrrat-go/jwx` through its `mldsa` module. HashiCorp Vault Enterprise's Transit engine has `ml-dsa`, `slh-dsa` and `hybrid` key types, and Vault 2.2 issues ML-DSA certificates from PKI.

### WireGuard tunnels

WireGuard's handshake is Noise IK over X25519, with no algorithm negotiation: a tunnel recorded today can be decrypted once X25519 falls (`harvest_now_decrypt_later`, role `key_exchange`). Its one post-quantum lever is the optional per-peer `PresharedKey`, a 256-bit symmetric secret mixed into every handshake. A recording is safe as long as that key never crossed the network under classical cryptography.

- **A `PresharedKey` already set** is a finding only for how it was distributed: written once by hand or by configuration management that runs over TLS with a hybrid group, it holds; sent over a classical channel, it gives no protection. Band it by that, and record a key that never rotates.
- **Internal tunnels** (site-to-site, node-to-node, bastions): propose **Rosenpass** beside the existing WireGuard. It runs a post-quantum key exchange (ML-KEM and Classic McEliece) between the peers and rotates their `PresharedKey` every two minutes. Stock WireGuard keeps running, nothing on the wire changes for it, and a peer without Rosenpass keeps working classically. Target `enable_hybrid`; the pull request adds the Rosenpass service and keys beside each peer's configuration. Read its documentation at task time for the version and the key distribution steps.
- **Kubernetes CNI encryption** (Cilium `encryption.type: wireguard`, Calico `wireguardEnabled`): the CNI manages the keys and offers no `PresharedKey` or post-quantum option, so this is `wait`. Name it in `trusted_by` as protecting pod-to-pod traffic, and note any mTLS layer above it with a hybrid group as what actually covers that traffic.
- **Hosted mesh VPNs** (Tailscale, NetBird and similar): the provider runs the handshake. `wait`, or a `human_task` to ask the vendor.
- **Post-quantum WireGuard forks**, such as [DyberVPN](https://github.com/dyber-pqc/DyberVPN) (ML-KEM-768 with X25519, ML-DSA-65 authentication in its `pqonly` mode, from BoringTun): a different handshake that stock WireGuard peers cannot complete, a new TOML configuration, and new code with no published audit. Replacing the VPN is a `human_task` for the person to evaluate, never a pull request. Mention it beside the Rosenpass option, not instead of it.
- **Static keys.** WireGuard's static X25519 keys also authenticate peers. Breaking one later lets an attacker impersonate a peer only once they can solve X25519 in real time, so this ranks below the recording threat; a `PresharedKey` covers it too.

## Never

- Merge, deploy, or rotate, create, revoke or delete a real key or certificate.
- Remove the classical algorithm in the same change that adds the post-quantum one, unless the person asked for a single switch.
- Weaken a control to make the migration easier: no disabled certificate checks, no downgraded protocol versions, no accepting unsigned input during a transition.
- Implement a cryptographic algorithm, or pull in an unreviewed implementation.

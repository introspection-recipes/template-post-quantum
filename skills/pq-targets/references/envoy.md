# Envoy

What Envoy and its add-ons supported when this file was written. The installed version's documentation wins where they differ.

## Internal tokens at an Envoy proxy

[`envoy-post-quantum`](https://crates.io/crates/envoy-post-quantum) (a Rust crate on crates.io, formerly `envoy-jwt-authz`) is an Envoy `ext_authz` gRPC service that verifies compact JWS signed with `"alg": "ML-DSA-65"` (RFC 9964) and RS256 in the same key set. No Envoy release's own `jwt_authn` verifies ML-DSA or any post-quantum scheme ([envoy#49839](https://github.com/envoyproxy/envoy/pull/49839) proposes it), so this is the path until one does. Read the README of the latest version on crates.io at task time: what follows is how version 0.1.1, the latest when last checked (8 December 2026), works. Link the crate's crates.io page in a pull request, never its source repository, which may not be public. If crates.io cannot be reached from this run, propose step 1 below only as far as Envoy's own `ext_authz` allows without it, and record the ML-DSA steps as `wait`.

- **Shape.** A `SecurityPolicy`'s `jwt` and `authorization` blocks become `extAuth` pointing at the service, with `failOpen: false`; the service's policy file carries the same providers (`issuer`, `audiences`, `jwks`, `token_sources`, `claim_to_headers`) and rules (claims, `scopes`). `deploy/envoy-gateway/security-policy.yaml` in the crate's package is the template.
- **Keys.** ML-DSA-65 public keys are published as `AKP` JWKs (`{"kty": "AKP", "alg": "ML-DSA-65", "kid": ..., "pub": ...}`) beside the existing `RSA` JWKs. A key verifies only the algorithm it is published for.
- **Transition, one pull request each:**
  1. Move the check to `extAuth` with the **same RS256 keys**: nothing changes for issuers or clients, and the tests prove the same tokens pass and fail as before, including a missing token (401), a wrong issuer, and a claim rule (403).
  2. Publish an ML-DSA-65 key beside the RSA key in the key set.
  3. Switch each issuer to sign ML-DSA-65, when its library can (for example a pyca/cryptography or BoringSSL release with ML-DSA keys; the crate's `examples/sign.rs` shows the token shape). An issuer whose library cannot stays on RS256 and is recorded as waiting.
  4. Remove the RSA key once the longest-lived RS256 token has expired.
- **Sizes.** A token grows by about 4 KB (the signature is 3,309 bytes), inside Envoy's default 60 KiB header limit; check every other hop (load balancers, the upstream server, any header copied into logs). A Kubernetes ConfigMap holds about 370 ML-DSA-65 public keys.
- **A person** generates the ML-DSA-65 signing key and decides where it is kept.


## Internal key exchange at Envoy

Envoy 1.40 and later offer `X25519MLKEM768` by default, upstream and downstream (`envoy.reloadable_features.pqc_default_ecdh_curves=false` turns it off); on those, check nothing pins `ecdh_curves` without it. On older Envoy, add `X25519MLKEM768` first to `ecdh_curves` (Envoy Gateway sets the same list through `ecdhCurves`), keeping the classical curves after it; Envoy links BoringSSL, which has had the group since 2024, but confirm the installed version accepts it with one handshake. Some lists are pinned on purpose: a list kept short for a peer serving TLS 1.2 with ECDSA keeps those entries and gains the hybrid in front. Check with one handshake against a local Envoy, with a client offering the hybrid and one not.

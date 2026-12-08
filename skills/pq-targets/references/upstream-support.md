# Upstream support and open work

Where a project the repository uses has no post-quantum option yet, a `wait` names what it waits for. These were open, or merged and not yet released, when last checked (8 December 2026); check each one's state at task time and cite it in the `wait`:

| Project | Work | State |
| --- | --- | --- |
| PgBouncer | [pgbouncer#1608](https://github.com/pgbouncer/pgbouncer/pull/1608): a groups list for client connections | Open, unreviewed |
| Valkey | [valkey#4502](https://github.com/valkey-io/valkey/pull/4502): a `tls-groups` setting | Merged, unreleased (latest release 9.2.1) |
| cert-manager | [cert-manager#9469](https://github.com/cert-manager/cert-manager/pull/9469): ML-DSA private keys; release in [#9553](https://github.com/cert-manager/cert-manager/issues/9553) | Merged; in the v1.22.0-alpha.0 prerelease, no stable release |
| Envoy | `jwt_authn` verifies no ML-DSA token in any release; [envoy#49839](https://github.com/envoyproxy/envoy/pull/49839) (issue [#49838](https://github.com/envoyproxy/envoy/issues/49838)) adds it. Until it ships, `envoy-post-quantum` ([envoy.md](envoy.md)) is the path | Open |
| Envoy Gateway | [envoyproxy/gateway#10773](https://github.com/envoyproxy/gateway/pull/10773): documents the new default curves | Open |
| Traefik | [traefik#14102](https://github.com/traefik/traefik/pull/14102): ML-DSA certificates | Open |
| Keycloak | ML-DSA realm keys merged (#55099, #55395); `AKP` keys in the JWKS ([keycloak#52815](https://github.com/keycloak/keycloak/issues/52815)) and post-quantum TLS ([keycloak#54160](https://github.com/keycloak/keycloak/issues/54160)) | Partly merged, unreleased |
| MongoDB | No groups setting and no public ticket | None |
| golang-jwt | [golang-jwt/jwt#561](https://github.com/golang-jwt/jwt/pull/561): ML-DSA, on Go 1.27 and later | Merged, unreleased (latest release v5.4.0) |
| PyJWT | [jpadilla/pyjwt#1256](https://github.com/jpadilla/pyjwt/pull/1256): ML-DSA | Open |
| jsonwebtoken (Rust) | [Keats/jsonwebtoken#535](https://github.com/Keats/jsonwebtoken/pull/535): ML-DSA | Open |
| nimbus-jose-jwt | No ML-DSA in its changelog through 10.11 | None |

Token libraries that already sign and verify ML-DSA JWS: `jose` (panva) 6.1.0+, `go-jose` 4.1.8+, `jwcrypto` 1.5.9+, `lestrrat-go/jwx` 4.4.0+ (built in on Go 1.27 and later, through its `mldsa` module on Go 1.26). HashiCorp Vault Enterprise's Transit engine has `ml-dsa`, `slh-dsa` and `hybrid` key types, and Vault 2.2 issues ML-DSA certificates from PKI.

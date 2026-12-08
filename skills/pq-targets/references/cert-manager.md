# Internal certificates from cert-manager

What cert-manager supported when this file was written. The installed version's documentation wins where they differ.

cert-manager accepts ML-DSA private keys (cert-manager/cert-manager#9469, merged October 2026) as an **alpha** feature. It is in the v1.22.0-alpha.0 prerelease (November 2026) but not in a stable release yet (v1.22.0 is tracked in cert-manager/cert-manager#9553): until it is, this is `wait` on that release, and the pull request may only prepare the second CA beside the first. Once released:

```yaml
spec:
  privateKey:
    algorithm: MLDSA
    size: 65        # 44, 65 or 87; 44 when omitted
```

- The feature gate `MLDSAPrivateKeys` must be on in **both** the controller and the webhook; with it off the webhook refuses `algorithm: MLDSA`. Turning a feature gate on is a change to the cluster's cert-manager installation: a pull request when the repository holds that installation's values, otherwise a `human_task`.
- cert-manager itself signs ML-DSA only in the **SelfSigned** and **CA** issuers (and their Kubernetes CertificateSigningRequest signers), so this is for private CAs. Other issuers pass the ML-DSA request to their CA, which decides; cert-manager does not test them. No public ACME CA issues ML-DSA certificates.
- The CA itself needs an ML-DSA key: a new `Certificate` with `isCA: true` and `algorithm: MLDSA`, and a new CA `Issuer` from it, beside the current one. Never re-key the current CA in place.
- Kubernetes CertificateSigningRequests for ML-DSA need a kube-apiserver built with Go 1.27 or later; `Certificate` and `CertificateRequest` resources do not. The API server logs `tls: failed to parse private key` for an ML-DSA key in a `kubernetes.io/tls` Secret; it is a warning only.
- **Both ends must speak it.** A TLS 1.3 handshake authenticated with ML-DSA needs the server and every client to support the ML-DSA signature scheme: BoringSSL does (`SSL_SIGN_ML_DSA_65`; see Cloudflare's [post-quantum authentication to origins](https://blog.cloudflare.com/post-quantum-authentication-to-origins)); Envoy only when its BoringSSL revision carries it; OpenSSL 3.5 has ML-DSA keys; Chrome 150 and later accept ML-DSA certificates and trust anchors for a private PKI, not the public web. Check each client's library version and run one handshake per client kind; a client without it fails the handshake outright, with no fallback.
- **Transition.** Issue the ML-DSA certificate beside the classical one, served on a second listener or port (or both from one listener, where the server picks the certificate by the client's signature algorithms and you have checked it does), move clients one at a time, and retire the classical certificate last. Trust the new CA in every client before any server presents an ML-DSA certificate.
- **A person** turns on the gate in each cluster, deploys, and decides when each client moves.

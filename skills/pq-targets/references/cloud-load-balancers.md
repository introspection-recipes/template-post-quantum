# Managed cloud load balancers

What each provider offered when last checked (8 December 2026). The provider's documentation wins where they differ.

AWS ALB and NLB: a post-quantum security policy, `ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09` (or `ELBSecurityPolicy-TLS13-1-2-Res-FIPS-PQ-2025-09`), which offers `X25519MLKEM768` and falls back to classical groups. The hop to targets cannot be chosen: AWS derives its policy from the listener's, and a post-quantum listener policy gives a post-quantum backend policy (`ELBSecurityPolicy-TLS13-1-0-PQ-2025-09`, or its FIPS form). The ALB also offers CNSA 2.0 interop policies (`ELBSecurityPolicy-TLS13-1-2-CNSA2-INTEROP2-FIPS-PQ-2026-07` and others).

Other providers: what their policy list offers.

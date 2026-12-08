# Managed cloud load balancers

What each provider offered when this file was written. The provider's documentation wins where they differ.

AWS ALB and NLB: a post-quantum security policy, `ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09` (or `-FIPS-PQ-2025-09`), which offers `X25519MLKEM768` and falls back to classical groups; a separate `-PQ-` policy covers the hop to targets. Policies offered when this skill was written (AWS, November 2025).

Other providers: what their policy list offers.

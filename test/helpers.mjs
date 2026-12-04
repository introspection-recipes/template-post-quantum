export function finding(overrides = {}) {
  return {
    id: "F-001",
    title: "Session tokens are signed with RS256",
    family: "RSA",
    algorithm: "RSASSA-PKCS1-v1_5 with SHA-256",
    key_bits: 2048,
    role: "signature",
    status: "vulnerable",
    band: "low",
    verdict: "confirmed",
    on_by_default: true,
    threat: "forgery",
    lifetime: "short",
    trusted_by: "The API's own verifier only",
    reach: "internal",
    places: [{ path: "src/auth/tokens.ts", line: 4 }],
    evidence: "code",
    target: { kind: "add_pq_alongside", summary: "Verify ML-DSA-65 tokens beside RS256, then switch the issuer" },
    ...overrides,
  };
}

export function area(overrides = {}) {
  return {
    id: "A1",
    title: "Tokens can't be forged once RSA falls",
    findings: ["F-001"],
    kind: "pull_request",
    threat: "A broken RSA key lets anyone mint session tokens.",
    change: "Verifiers accept ML-DSA-65 tokens beside RS256.",
    keeps: "Every RS256 token issued today keeps working.",
    you_do: ["Generate the ML-DSA-65 signing key."],
    verify: "Round trips with both algorithms; a disallowed algorithm is refused.",
    ...overrides,
  };
}

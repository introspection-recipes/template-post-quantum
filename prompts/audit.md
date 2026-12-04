---
suggest: true
description: Audit a repository for post-quantum readiness
argument-hint: "[owner/repo]"
---

Audit ${1:-the granted repository} for quantum-vulnerable public-key cryptography with the work list. Write the report, the remediation plan, the CBOM and summary.json, and change nothing in the repository.

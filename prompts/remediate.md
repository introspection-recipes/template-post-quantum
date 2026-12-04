---
suggest: true
description: Audit, then fix and verify every code-fixable item
argument-hint: "[owner/repo]"
---

Audit ${1:-the granted repository} for quantum-vulnerable public-key cryptography, then remediate all code-fixable work items: test each against the unchanged code first, make the change, have it verified independently, and open a pull request only for a change that passed. Never merge.

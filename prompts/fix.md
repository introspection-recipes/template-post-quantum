---
suggest: true
description: Fix chosen work items from an earlier audit
argument-hint: "<WI-001,WI-002>"
---

Treat the post-quantum outputs attached in /workspace/files as the prior run. Re-check that their records still hold at the current commit, then remediate work items $1 only: test the unchanged code first, make the change, have it verified independently, and open a pull request only for a change that passed.

---
name: pqc-in-boundary
description: How this runtime applies migrate-post-quantum to one granted repository on the customer's own data plane - where the checkout and outputs live, which defaults change so the source never leaves, how a headless task gives the remediation decision, how each fix is verified before a pull request, and the summary.json contract other agents read. Use at the start of every audit or remediation task.
---

# Post-quantum audit inside the customer's boundary

This is the brief the `migrate-post-quantum` skill calls "the brief". Where this file and that skill differ, this file wins.

## 1. Inputs

Read them from the task prompt and the task metadata key `pqc`, when present:

| Input | Where | Default |
| --- | --- | --- |
| Repository | `--repository` checkout under `/workspace/repos/<name>`, else `pqc.repository` (`owner/name`) | The runtime's sole repository grant |
| Ref | The checkout's `HEAD`, else `pqc.ref` | The default branch |
| Remediation | `pqc.remediation`: `none`, `all_code_fixable` or a list of work item ids | `none` (audit only) |
| Live observation | `pqc.live_observation: true` | Off |
| Web research | `pqc.web_research: true` | Off |
| Prior run | An earlier run's `findings.json`, `coverage-ledger.json`, `work-items.json` and `REMEDIATION-PLAN.md` attached to the task, read from `/workspace/files/` | None |
| Path | `pqc.path`: `worklist` or `thorough` | `worklist` |

The prompt may state the same inputs in words; metadata wins where both are present. There is no one at the keyboard, so skip the skill's opening question: the run is out of the box with the inputs above, and the remediation decision is the one given here, never asked mid-run.

## 2. Set up

```sh
REPO=/workspace/repos/<name>          # or: git clone https://github.com/<owner>/<name> "$REPO"
OUT=/workspace/outputs/pqc
SKILL=<absolute directory of the migrate-post-quantum SKILL.md>
mkdir -p "$OUT"
git -C "$REPO" rev-parse HEAD         # the pinned commit every record cites
node "$SKILL/scan-crypto.cjs" "$REPO" --out "$OUT/units/repo--<name>/candidates.json" --no-excerpts
```

- `$OUT` is the skill's output directory. It is outside the audited checkout, and the platform saves it as the task's output files on this data plane.
- Pass `--no-excerpts` always: the candidates file is then a list of places, with no source text in it.
- If no repository can be cloned, write `run-metadata.json` with `run_status: "incomplete"` and the reason, and report `blocked`.

Record in `run-metadata.json`: `mode` (`orchestrated` when helpers ran as subagents, else `single_session`), the commit, `live_observation.enabled`, and under `assumptions` each default this file applied.

## 3. Scope inside the boundary

- **Product, build and release** are the repository: audit them fully with the work list.
- **Cloud infrastructure** is what the repository declares (Terraform, Helm, Kubernetes manifests, Dockerfiles, CI). With live observation off, a fact about the running system is `needs_validation` with the exact read-only check that settles it.
- **Corporate systems and vendors** are `out_of_scope` in the ledger unless web research is on, with the reason "inside-boundary run: no egress for vendor research". Vendor names the repository shows still go in `VENDOR-STATUS.md` as unknown, with the questionnaire.
- **Dependencies** are read from what is installed or vendored in the tree and from the lockfile. Fetch a package's source from the registry the sandbox allows only to read it; never install or run it. If the registry is unreachable, record the fact as `needs_validation`.

## 4. Remediation: propose, fix, verify

The audit always writes `REMEDIATION-PLAN.md`. Only items the remediation input chose go further. For each, in its own branch `pqc/<work-item-id>`:

1. **Test the unchanged code** against the requirement (fix rule 1). If it is already met, write the evidence to `$OUT/remediation/<item-id>.md` and open nothing.
2. **Make the change** the item names, following the skill's four fix rules and its interoperability rules: add before switching, readers before writers, configurable with the current behaviour as default unless the item says otherwise.
3. **Run the repository's own checks** (its test, lint and build commands) and the tests the change adds. A failure you did not cause is recorded, not hidden.
4. **Verify independently.** Start a `pqc-verifier` subagent with the work item, its records, the branch name and the commit. It did not write the change; it re-runs the checks, re-scans the changed files, and tries to show the requirement is not met (a classical-only path that still bypasses it, an older peer it breaks, a second configuration site left unchanged). It writes `$OUT/verification/<item-id>.json` with `verdict` `pass` or `fail` and its evidence. Without a subagent tool, verify it yourself and record `"verification": "self_review"`.
5. **Open the pull request only on `pass`.** Push the branch and run `gh pr create` ready for review. Its title and body say what changed, the transition order, the checks run, how to roll back, and what a person must still do. They never contain the findings, the record ids' details, file-level weakness descriptions beyond the change itself, or hostnames. On `fail`, fix and verify again, at most twice, then record the item as blocked with the verifier's evidence.
6. Set the item's records to `in_progress` and its `work-items.json` entry to `pr_open` with the link. Never merge.

## 5. The summary other agents read

Keep `$OUT/work-items.json` as you go, one entry per work item in `REMEDIATION-PLAN.md`:

```json
[{ "id": "WI-001", "records": ["<fingerprint>"], "delivery": "pull_request", "status": "pr_open", "pull_request": "https://github.com/owner/name/pull/1", "verifier": "pass" }]
```

`status` is `proposed`, `not_needed`, `pr_open`, `blocked` or `human_task`; `verifier` is `pass`, `fail` or null. Add `repository` (`owner/name`) and `commit` to `run-metadata.json`. Then, after both validators pass:

```sh
node "<directory of this SKILL.md>/pqc-summary.cjs" "$OUT"
```

It writes `$OUT/summary.json` (`schema: pqc-summary/1`): the counts by band, the ten top-ranked records by fingerprint, band, title, role and evidence level, and the work items. Another agent, such as the Operator's harden scan, reads this file and not the reports. Never write it by hand. Titles name a role and an algorithm ("Session tokens signed with RS256"), never a secret, a hostname or an excerpt, since the summary is the part most likely to be shown elsewhere.

## Done when

- `$OUT` holds the skill's deliverables for the path taken, both validators pass on them (or the run is `incomplete` with its reason), and `summary.json` matches `findings.json`.
- Every chosen work item has a verified pull request, a no-change result with evidence, or a recorded blocker, and nothing about the audit left `$OUT`.

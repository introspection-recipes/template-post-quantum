# Post-quantum migration agent

A Recipe that audits one granted GitHub repository for quantum-vulnerable public-key cryptography (RSA, ECDSA, ECDH, EdDSA, X25519, finite-field Diffie-Hellman, DSA), proposes fixes, verifies each fix independently, and opens a pull request only for a fix that passed. It is built to run on a customer's own data plane, so the code it reads does not leave their boundary.

The method is Factory's [`migrate-post-quantum`](https://github.com/Factory-AI/migrate-post-quantum) skill, vendored unchanged under `skills/migrate-post-quantum/`. The clone-and-pull-request mechanics come from [`slack-coding-agent`](https://github.com/introspection-recipes/slack-coding-agent), without Slack.

## What a task does

1. **Clone** the repository from the runtime's GitHub grant, at the ref the task names.
2. **Audit** with Factory's measured work list: the lead maps the modules, six `pqc-helper` subagents read areas A to F (keys and signing, protocols, transport, pinned dependencies, release chain, shipped extras), and the lead runs the product locally for area G. The records are merged, banded `high`/`medium`/`low`, ranked, and gap-checked, then checked by the skill's validators.
3. **Report** to `/workspace/outputs/pqc/`: `REPORT.md`, `REMEDIATION-PLAN.md`, `findings.json`, a CycloneDX 1.6 `cbom.json`, `coverage-ledger.json`, and `summary.json`, the machine-readable result another agent reads.
4. **Fix** only the work items the task chose. For each one: test the unchanged code first and change nothing if it already meets the requirement; otherwise make the change on `pqc/<work-item>`, run the repository's checks, and hand the branch to a `pqc-verifier` subagent that did not write it and tries to show the requirement is still not met.
5. **Open a pull request** only for a change the verifier passed. A person merges it. The agent never merges, never touches real keys or certificates, and never changes production.

The extension `ralph-loop.mjs` keeps a long audit going across turns until the agent reports `done`, `blocked` or `awaiting_user`, with a ceiling of 20 continuations (`RALPH_MAX_CONTINUATIONS`).

## Keeping the code inside the boundary

The goal is that a customer installs Introspection behind their firewall and runs this check on their own code, with nothing leaving even though the agent clones from GitHub and opens pull requests there. What the Recipe sets, and what the deployment has to provide:

| Path the code could take | How this setup keeps it in |
| --- | --- |
| The data plane: sandbox, task files, conversations, telemetry | A BYOC or on-prem data plane in the customer's account ([Choose where your data runs](https://docs.introspection.dev/security)). |
| Model calls | `llm_mode: byok` in the manifest. Bind an `llm` endpoint inside the boundary: a cloud model service in their own account or a self-hosted model. Change `ai.model` in `agents/*.yaml` to match its provider. |
| Observation extraction | It goes through Introspection's model gateway by default. **Ask Introspection to turn it off for the project**, otherwise conversation text, and any source quoted in it, leaves. |
| GitHub | The code already lives on GitHub (or GitHub Enterprise Server inside the firewall). The agent reads it from there and writes only pull request branches back. Pull request text describes the change and never the audit's findings. |
| The audit itself | Written only to `/workspace/outputs/pqc/`, saved as task files on the customer's data plane. Never committed, never in a pull request, never in memory. The scanner runs with `--no-excerpts`. |
| Web research and live probes | Off by default (`pqc.web_research`, `pqc.live_observation`). Vendor and corporate-system areas are recorded as out of scope instead. Turn either on per task when the customer allows that egress. |
| Slack and other connectors | None are declared. Results are read from the task's output files. |

What is still not covered: the control plane holds identities, audit records and the bindings' encrypted credentials, as for any BYOC project; and the CLI login and task creation go through it. No source or finding does.

## Deploy

1. Register the repository and replace the `your-org/your-repo` placeholder in `.introspection/post-quantum.yaml`. An unregistered repository grants nothing.
2. Bind the model endpoint for byok:

   ```bash
   introspection bindings credentials create --name ANTHROPIC_API_KEY --from-env ANTHROPIC_API_KEY -r post-quantum
   introspection bindings endpoints create --kind llm --name anthropic \
     --endpoint-url https://<model endpoint inside your boundary> \
     --header 'x-api-key=${ANTHROPIC_API_KEY}' -r post-quantum
   ```

3. Turn on required-review branch protection for every branch the agent can push to. A token with `contents: write` and `pull_requests: write` could otherwise merge.
4. Run `introspection check` and merge to build a version.

## Run

An audit, changing nothing:

```bash
introspection tasks create --runtime post-quantum -e staging \
  --repository acme/api-service@main \
  --prompt "Audit acme/api-service for post-quantum readiness. Change nothing."
```

An audit that also fixes and verifies, given up front because no one answers questions in the task:

```bash
introspection tasks create --runtime post-quantum -e staging \
  --repository acme/api-service@main \
  --metadata '{"pqc":{"remediation":"all_code_fixable"}}' \
  --prompt "Audit acme/api-service for post-quantum readiness, then fix and verify the code-fixable items."
```

Fixing chosen items from an earlier audit: attach that run's `findings.json`, `coverage-ledger.json`, `work-items.json` and `REMEDIATION-PLAN.md` with `--file @<path>` and ask for `WI-001` and `WI-003` with `"pqc":{"remediation":["WI-001","WI-003"]}`. The `audit`, `remediate` and `fix` prompt templates offer the same three as suggestions.

Every input the agent reads, and its default, is in [`skills/pqc-in-boundary/SKILL.md`](skills/pqc-in-boundary/SKILL.md#1-inputs).

## `summary.json`

`skills/pqc-in-boundary/pqc-summary.cjs` writes it from the validated output, so it never depends on the model's prose:

```json
{
  "schema": "pqc-summary/1",
  "repository": "acme/api-service",
  "commit": "<sha>",
  "run_status": "complete",
  "counts": { "high": 2, "medium": 2, "low": 1, "informational": 0, "needs_validation": 3 },
  "top": [{ "fingerprint": "...", "band": "high", "verdict": "confirmed", "title": "...", "function": "key_exchange", "evidence_level": "code", "work_item": "WI-001" }],
  "work_items": [{ "id": "WI-001", "delivery": "pull_request", "status": "pr_open", "pull_request": "...", "verifier": "pass" }]
}
```

## Running it from the Operator's harden scan

Proposed, not built: [`docs/harden-integration.md`](docs/harden-integration.md).

## Develop

```bash
npm test                # Factory's script tests and pqc-summary's
introspection check     # needs Node.js 24
```

`skills/migrate-post-quantum/` is a vendored copy of Factory-AI/migrate-post-quantum at `6f636d2`. Update it by copying the upstream `skills/migrate-post-quantum/` over it, unchanged; put any adaptation in `skills/pqc-in-boundary/`, which the skill treats as "the brief" and which wins where they differ.

## Limits

- **Not yet run end to end on the platform.** `introspection check` passes and the scripts are tested; a staging run against a real repository is the next step.
- Factory measured the work list on four open source codebases: it found about 82 to 90% of known items with no wrong findings, against 67 to 75% for an agent without the skill. Ranking was not dependably better, and the cloud, corporate and vendor parts were not measured. See the [upstream README](https://github.com/Factory-AI/migrate-post-quantum#what-was-measured-and-what-was-not).
- With live observation off, everything about the running system is `code` or `needs_validation`, never `live`.
- A green verifier shows the change passes the repository's checks and the verifier's attempts to break it. It does not show the migration is complete.

## License

Apache-2.0, except `skills/migrate-post-quantum/`, which is MIT (Factory, with a Cloudflare notice) as its own `LICENSE` and `NOTICE.md` say, and `test/fixtures/sample-output/`, copied from the same project.

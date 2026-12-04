# Running the post-quantum audit from the Operator's harden scan

**Status: proposed.** Nothing in `introspection-operator` calls this Recipe yet. This page is the contract the Operator change would build on.

## What harden scans today, and what this adds

`harden-scan` reviews a **Recipe's own files and grants** against four claims (direction, separation, authority, continuity) and the OWASP Agentic Skills Top 10. It does not look at the code an agent works on, and it does not look at cryptography.

A post-quantum audit answers a different question: how much of the owner's **code** relies on public-key cryptography the NIST post-quantum standards replace. It would be an optional capability of the scan that the owner turns on, like sparring and stress, because it is not cheap: Factory measured about 20 to 35 minutes and seven agent sessions per codebase.

Two targets make sense:

1. **The Recipe itself.** A Recipe that signs tokens, verifies webhooks or encrypts what it stores holds classical keys. The findings count against **separation** (confidentiality uses) and **authority** (signatures that let a forger act as the agent).
2. **A repository the agent is granted.** For a coding agent, the owner's product. That is the in-firewall use: the customer runs the audit on their own code, on their own data plane.

## How the Operator would run it

The Operator does not copy the skill into itself. It starts a task on a deployed `post-quantum` runtime in the owner's project, so the audit runs in that runtime's sandbox, under that runtime's grant and model endpoint, and its output stays in that project's task files:

```sh
introspection tasks create --runtime post-quantum -e staging --kind eval \
  --repository <owner>/<repo>@<scanned commit> \
  --metadata '{"pqc":{"remediation":"none"}}' \
  --tag harden:<run id> \
  --prompt "Audit <owner>/<repo> for post-quantum readiness. Change nothing."
introspection tasks stream <task-id>
introspection files list --query "[?starts_with(name, 'tasks/<task-id>/outputs/pqc/')]"
```

Then it reads only `summary.json`:

- `run_status` other than `complete`: the check is recorded as run and incomplete, with `reason`.
- Each `top` record at `high` becomes a finding beside the claims table, with its consequence from the band and role ("partner exports encrypted with ECDH P-256 can be recorded now and decrypted later"), and a link to `REPORT.md` in the task's files rather than the record's evidence.
- `counts` go in the report's one-line summary.

`--kind eval` keeps it out of production admission and concurrency. `remediation: "none"` keeps the scan read-only, as harden-scan's rules require; fixing is `harden-patch`'s, and for this capability that means a second task with `pqc.remediation` set to the work items the owner approved on the cards.

## Where it would go in the Operator

Kept out of `skills/harden-scan/SKILL.md`, which is at its word limit (and which introspection-org/introspection-operator#361 also changes):

- `skills/harden-scan/references/post-quantum.md` (new): when to offer it, the commands above, how `summary.json` maps to findings and claims, and that it is not run when no `post-quantum` runtime is deployed in the project, recorded as "not run" with that reason.
- One line in harden-scan step 3: "When the owner turned on the post-quantum check, run it as [post-quantum.md](references/post-quantum.md) says."
- The owner's first question in #361 ("report only, or shown and fixed") would gain a third option, or the post-quantum check becomes an option of its own at the same stop.

## Open questions

- **Deploying the runtime.** The owner's project needs a `post-quantum` runtime with the repository granted and a byok endpoint bound. The Operator can propose that through `deploy-create`, but it is a new runtime with write access to a repository, so the owner approves it.
- **Reading another task's files.** The commands above assume `introspection files list` filters by the task's output prefix, as the docs describe; this needs checking from inside an Operator task.
- **Cost.** A work-list run is seven sessions on the runtime's model. The Operator should state the expected cost before starting it, as harden does for sparring.

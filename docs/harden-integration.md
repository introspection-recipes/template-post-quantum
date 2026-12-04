# The post-quantum check from the Operator

**Status: in review.** `harden-scan` offers this check as an owner's option on introspection-operator's `claude/sharp-dirac-6m6fcw` branch (`skills/harden-scan/references/post-quantum.md`). Onboarding does not offer it yet. This page is the contract both sides build on.

## Two ways in

1. **Onboarding a customer's codebase.** A customer installs Introspection on their own data plane and asks the Operator to check their code. The Operator connects the repository, deploys this Recipe with that repository granted, runs the check, and shows the cards in its own review.
2. **An option of the harden scan.** `harden-scan` reviews a Recipe's own files and grants against four claims and the OWASP Agentic Skills Top 10. It does not look at cryptography, or at the code an agent works on. The post-quantum check would be an option the owner turns on, like sparring and stress, because it costs several agent sessions. Its findings count against **separation** (key exchange and encryption: harvest now, decrypt later) and **authority** (signatures: a forger acts as the agent or its owner).

Both run the same Recipe, as its own runtime in the customer's project, so the check runs under that runtime's grant, model endpoint and storage, never inside the Operator.

## The flow

```text
 Operator                                   post-quantum runtime
 --------                                   --------------------
 onboarding-repository: introspection_open
   {kind: integration, provider: github}
   {kind: repository, provider: github, name}
 deploy-create: post-quantum from
   introspection-org/recipe-post-quantum,
   runtime.github.repositories: [<repo>]
 tasks create  --metadata pq.mode=delegated ---> pq-connect, pq-scan, pq-review
                                                 (cards written, all pending)
 read summary.json and cards/ <------------------ outputs/pq/
 review_artifacts on the same cards
 tasks create  --metadata pq.approved=[A1,A3] -> pq-fix: verify, pull requests
 read summary.json <----------------------------- pull request links
```

Commands, inside an Operator task:

```sh
introspection tasks create --runtime post-quantum -e staging --kind eval \
  --repository <owner>/<repo>@<commit> \
  --metadata '{"pq":{"mode":"delegated"}}' \
  --tag pq:<run id> \
  --prompt "Check <owner>/<repo> for post-quantum risks."
introspection tasks stream <task-id>
introspection files list --query "[?starts_with(name, 'tasks/<task-id>/outputs/pq/')].name"
```

The Operator reads `summary.json` (`schema: pq-summary/1`) for counts and areas, downloads the card files the summary's areas name, and puts them in its own `review_artifacts`. The approved area ids go into the fix task:

```sh
introspection tasks create --runtime post-quantum -e staging \
  --repository <owner>/<repo>@<commit> \
  --file <findings.json id> --file <areas.json id> \
  --metadata '{"pq":{"mode":"delegated","approved":["A1","A3"]}}' \
  --prompt "Fix the approved post-quantum areas."
```

The scan task's `findings.json` and `areas.json` are attached to the fix task, so it does not scan again. `pq-fix` re-reads each finding at the current commit before changing anything.

`--kind eval` keeps the scan out of production admission and concurrency. Harden stays read-only: the scan task opens nothing, and only an area the owner approved on a card becomes a fix task, which matches `harden-patch`'s rule that the owner approves an outcome.

## Where it would go in the Operator

- `skills/harden-scan/references/post-quantum.md` (new): when to offer the check, the commands above, how `summary.json` maps to findings against the claims, and "not run" with its reason when no `post-quantum` runtime is deployed. `harden-scan/SKILL.md` gains one line pointing at it, since that skill is at its word limit and introspection-org/introspection-operator#361 also changes it.
- `onboarding`: a fourth choice in what's next, "Check my code for post-quantum risks", which takes `onboarding-repository`'s connected repository into the flow above.

## Open questions

- **Attaching one task's output files to another.** `--file` takes an uploaded file's id; a task's output files are files of the project, so their ids should work. Check this from inside an Operator task.
- **Deploying the runtime.** It writes to a repository, so the owner approves the deploy, as `deploy-create` already asks.
- **Cost.** A check is seven sessions on the runtime's model, plus one verifier per approved area. The Operator states the expected cost before starting.

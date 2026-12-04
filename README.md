# Post-quantum check

A Recipe that checks a codebase for public-key cryptography a quantum computer breaks (RSA, ECDSA, ECDH, EdDSA, X25519, Diffie-Hellman, DSA), shows the person the areas most worth improving, and opens a verified pull request for each area they approve. It is built to run where the customer's code already is: on their own machine, or on a data plane in their own cloud, so the code never leaves their boundary.

## What the person sees

```text
 "Check my code for post-quantum risks"
        |
 CONNECT   Which code? A checkout already here, a repository this agent
           is granted, or connect one: GitHub install, then the repository,
           each through introspection_open
        |
 SCAN      Six reader subagents inventory keys and signing, protocols and
           tokens, transport, dependencies, build and deployment, and
           shipped extras; the lead runs the code locally where it can.
           Findings are banded high / medium / low by threat:
           harvest now, decrypt later (key exchange) or forgery (signatures)
        |
 REVIEW    At most eight areas to improve, one card each, in review_artifacts:
           approve, approve with a comment, or request changes
        |
 FIX       For each approved card: test the unchanged code, make the change
           on pq/<area>, a verifier subagent tries to break it, and a pull
           request opens only when it passes. Nobody but a person merges
```

Each card is an outcome the person approves, not a mechanism: what will hold afterwards, where in the code, what changes, what keeps working for clients that have not changed, what they would still do themselves (generate a key, deploy), and how it is checked.

## Package

| Path | What it is |
| --- | --- |
| `SYSTEM.md` | Trust, scope and the in-boundary rules |
| `agents/agent.yaml` | The lead: `ask_user_question`, `introspection_open`, `review_artifacts`, `show_artifact`, and the two subagents |
| `agents/pqc-reader.yaml` | Reads one area and writes notes; never edits |
| `agents/pqc-verifier.yaml` | Checks a change it did not write, in its own worktree, and tries to show it fails |
| `skills/pq-connect` | Find or connect the code; set up the output outside the checkout |
| `skills/pq-scan` | The method, `scan.mjs` (places to read, never source text), `owners.mjs` (each path read by one reader) and `validate.mjs` (the findings contract) |
| `skills/pq-review` | Grouping into at most eight areas, and `cards.mjs`, which checks them and writes the cards |
| `skills/pq-fix` | Fix, verify, pull request, and `summary.mjs` |
| `skills/pq-targets` | What is at risk, the bands, and the migration target for each kind of use |
| `extensions/continue-until.mjs` | Keeps a long check going across turns until `summary.mjs` writes `summary.json`, up to 12 continuations (`MAX_CONTINUATIONS`). The same file as slack-coding-agent's, but with its own done signal |

The scripts are plain Node.js with no dependencies, so the output files are checked by code rather than by the model: at most eight areas, each finding in one area, no source text or key material in a finding, and a `summary.json` another agent can read.

## Keeping the code inside the boundary

| Path the code could take | How it stays in |
| --- | --- |
| On their own machine | `introspection local --work-dir <this Recipe>`, run from inside their checkout, checks that checkout. Nothing is cloned, and the results go to `~/.introspection/post-quantum/`. |
| The data plane: sandbox, task files, conversations, telemetry | A BYOC or on-prem data plane in the customer's account ([Choose where your data runs](https://docs.introspection.dev/security)). |
| Model calls | `llm_mode: byok`: bind an `llm` endpoint inside the boundary and set `ai.model` in `agents/*.yaml` to match its provider. Locally, the model the person's Pi uses. |
| Observation extraction | Goes through Introspection's model gateway by default. **Ask Introspection to turn it off for the project.** |
| GitHub | The code already lives there (or on GitHub Enterprise Server inside the firewall). The agent reads it and writes only `pq/*` branches and pull requests, which describe their change and never the findings. |
| The results | Only in the output directory, outside the checkout: the task's output files on the platform, or the local folder above. Never in a commit, pull request, comment or memory. Cards and reports name places by path and line and never quote code. |
| Web and live systems | None. No web research and no probes of the organization's running systems: findings are `code` or `local_run`, never `live`. |

## Run it on your own machine

Start in the checkout to check and point `--work-dir` at this Recipe. Pi runs in the directory you start it from, and the Recipe is found from `--work-dir`:

```bash
cd ~/src/your-repo
introspection local --work-dir ~/src/recipe-post-quantum -- "Check this repository for post-quantum risks. Skip apps/legacy-vpn."
```

Naming a path in the prompt also works from anywhere ("Check ~/src/your-repo"). Paths you ask it to skip are recorded in `run.json` and listed in `THREATS.md`. The model is your local Pi configuration's, and the results land in `~/.introspection/post-quantum/<repo>/<timestamp>/`.

## Deploy on the platform

1. Deploy your own copy: a repository of yours holding this Recipe, which the Operator can create for you. In its `.introspection/post-quantum.yaml`, grant the repositories to check:

   ```yaml
   runtime:
     llm_mode: byok
     github:
       repositories:
         - your-org/your-repo
       permissions:
         contents: write # read, for a scan that opens no pull requests
         pull_requests: write # leave out with contents: read
   ```

   The platform clones only what this grant names, and a task's `--repository` outside it is dropped. A repository connected later in a chat needs adding here and deploying again; the agent says so when it happens.

2. Bind the model endpoint:

   ```bash
   introspection bindings credentials create --name ANTHROPIC_API_KEY --from-env ANTHROPIC_API_KEY -r post-quantum
   introspection bindings endpoints create --kind llm --name anthropic \
     --endpoint-url https://<model endpoint inside your boundary> \
     --header 'x-api-key=${ANTHROPIC_API_KEY}' -r post-quantum
   ```

3. Turn on required-review branch protection on every branch the agent can push to: a token with `contents: write` and `pull_requests: write` could otherwise merge.
4. `introspection check`, then merge to build a version, and start a chat on the runtime: "Check my code for post-quantum risks".

## Run it from another agent

A task with `"pq": {"mode": "delegated"}` in its metadata asks nothing: it scans, writes the cards, and ends with every area `pending`. The calling agent shows the cards to its person and starts a second task with `"pq": {"approved": ["A1", "A3"]}` to fix those. Both read and write the same files, and `summary.json` is what the caller reads. [`docs/harden-integration.md`](docs/harden-integration.md) is the proposal for the Operator's harden scan and onboarding.

## Develop

```bash
npm test               # the scripts' tests
introspection check    # needs Node.js 24
```

## Limits

- **Not yet run end to end with a model.** `introspection check` passes and the scripts are tested; a staging run against a real repository is next.
- The scanner finds places to read. It misses algorithms a library picks by default, configuration generated at build time, and anything outside the tree, which is why the readers and the local run exist.
- Without live observation, a finding says what the code does, not what a deployment runs.
- A passing verifier shows the change passes the repository's checks and the verifier's attempts to break it, not that the migration is complete.

## Credits

The shape of the scan, one lead with six helpers on fixed areas, one finding per distinct fact, three bands kept small, and "test the unchanged code before changing it", follows the method Factory published and measured in [Factory-AI/migrate-post-quantum](https://github.com/Factory-AI/migrate-post-quantum) (MIT). The text and code here are written for this Recipe. The clone and pull-request mechanics come from [`slack-coding-agent`](https://github.com/introspection-recipes/slack-coding-agent).

## License

Apache-2.0.

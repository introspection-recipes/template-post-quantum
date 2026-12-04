# Post-quantum check

A Recipe that checks a codebase for public-key cryptography a quantum computer breaks (RSA, ECDSA, ECDH, EdDSA, X25519, Diffie-Hellman, DSA), shows the person the areas most worth improving, and opens a verified pull request for each area they approve. It is built to run where the customer's code already is: on their own machine, or on a data plane in their own cloud. With their own model endpoint as well, the code never leaves their boundary.

## What the person sees

```mermaid
flowchart TD
    ask(["Check my code for post-quantum risks"]) --> connect
    connect["CONNECT<br/>Which code? A checkout already here,<br/>a granted repository, or connect one"] --> scan
    scan["SCAN<br/>The lead maps the code and<br/>runs it locally where it can"] --> readers
    readers[["READERS, one area each<br/>read and reply with notes<br/>no shell, no writes"]] --> findings
    findings["FINDINGS<br/>The lead merges the notes, bands them<br/>high, medium or low, and writes the threats"] --> mode{"Report only?"}
    mode -- yes --> report(["The report is shown.<br/>Nothing is changed"])
    mode -- no --> review{{"REVIEW<br/>The person decides each card:<br/>approve, comment, or request changes"}}
    review -- not approved --> skip(["No change for that area"])
    review -- "approved: a person's task, or a wait" --> steps(["The steps or the review date are written.<br/>Nothing is changed"])
    review -- "approved: a code change" --> choice{{"Would you like a different model to review<br/>the pull requests before they're marked ready?"}}
    choice --> fix["FIX<br/>The lead tests the unchanged code, then<br/>changes it in its own worktree and runs the checks"]
    fix -- "already met" --> met(["The evidence is written.<br/>Nothing is changed"])
    fix --> gate{"GATE<br/>Is this area approved, by the review<br/>or by the task that started the run?"}
    gate -- no --> refused(["Refused"])
    gate -- "yes, and the person answered<br/>No, I have my own review process" --> ready(["Pull request opened ready on pq/area.<br/>A person merges"])
    gate -- "yes, and the person answered<br/>Yes, review first" --> draft(["Draft pull request opened on pq/area"])
    draft --> ci["CI<br/>The lead confirms the draft and waits for its checks,<br/>at most 30 minutes and two fixes for a failure the change caused"]
    ci -- "still failing or running<br/>when the budget runs out" --> held
    ci --> verify[["VERIFIER, a different model<br/>tries to break the draft<br/>reports, never commits"]]
    verify -- "a blocking problem" --> refix["The lead checks each blocking problem, fixes<br/>the confirmed ones with new commits,<br/>and lists the minor ones for the person"]
    refix --> verify2[["SECOND REVIEW, the last<br/>checks the blocking problems are fixed<br/>and reviews only the new diff"]]
    verify -- "no blocking problem,<br/>or interrupted: no more fixes" --> green{"CI on the final commit,<br/>whatever the review found"}
    verify2 --> green
    green -- "review passed, CI green" --> marked(["Marked ready for review.<br/>A person merges"])
    green -- "CI failing, or still running<br/>after 15 minutes" --> held(["Left a draft,<br/>checks_failed or checks_pending"])
    green -- "a blocking problem stands,<br/>or the review was interrupted" --> kept(["Left a draft, review_failed,<br/>with what is still open"])
```

Each card is an outcome the person approves, not a mechanism: what will hold afterwards, where in the code, what changes, what keeps working for clients that have not changed, what they would still do themselves (generate a key, deploy), and how it is checked.

When the person approves at least one code change, the agent asks once whether a different model should review each pull request before it is marked ready. **Yes, review first** opens each one as a draft. The lead confirms the draft exists and waits for its CI checks, so the review is not spent on what CI catches: at most 15 minutes at a time, and before the review at most 30 minutes and two fixes in all. A failure the change caused is fixed with a new commit. A failure is recorded as pre-existing, and not fixed, only when the same check fails the same way on the base branch; one that only looks unrelated or flaky counts as failing. A pull request that shows no checks yet is not taken to have none. `gh pr checks --watch` exits at once while no check is registered, so the lead polls `gh pr checks` every 20 seconds for at most 3 minutes, the one `sleep` it makes, and records `none` only when no check registers in that time and no workflow runs on pull requests. When the budget runs out with a check still failing or running, the pull request stays a draft and no review starts. Then the verifier, on GPT-6.2 Astra, reviews it and replies with the problems it finds, changing nothing; the lead checks each blocking problem the verifier reports against the code, fixes the confirmed ones with new commits, and has it reviewed once more. That makes at most two reviews per area in total, the first and one after fixes, and never a third. After the last review, whatever it found, the lead checks CI again on the draft's final commit and records it: a draft is marked ready only when the review passed and every required check passed, was skipped, or fails the same way on the base branch. Otherwise it stays a draft, recorded `pr_draft` with a reason: `checks_failed`; `checks_pending`, when its checks are still running after 15 minutes (a repository whose CI builds images can take 30 to 60 minutes, and the run does not wait that long); `review_failed`, when a blocking problem still stands after the second review, or a review was interrupted (`verifier` `interrupted`), which ends the review whether it was the first or the second: the lead records CI on the head as it is, and fixes and reviews nothing more; or `self_review`, when no independent reviewer ran. `decisions.json` and `summary.json` record each pull request's CI state on its final commit as `ci`: `pass`, `fail`, `pending`, `none` (the repository runs no checks on it) or `not_awaited`. **No, I have my own review process** opens each pull request ready for review once the repository's own checks pass, for teams whose existing reviewers, including any AI review agents, take it from there; no verifier runs and CI is not awaited (`ci` `not_awaited`).

The verifier is a different model family from the lead on purpose, so its review does not share the author's blind spots.

The reviews are sized to the change, so a small change gets a short review:

- **Severity.** Each problem the verifier returns is `blocking` (wrong or broken behaviour, a false claim in the change, a security issue, a check the change makes fail, or a piece the card promised that is missing) or `minor` (wording, a small omission, an improvement). A review fails only on a blocking problem. Minor ones never start another review: the lead fixes a trivial one alongside a blocking fix, and lists the rest for the person, since the pull request's body is written once.
- **The changed paths decide what runs.** The verifier runs only the checks that cover the paths the change touches; a change to docs or text only runs no test suite, and its commands and claims are checked against the repository, statically where possible. The lead runs the checks on the unchanged code once, before the change, and the verifier reads those logs instead of running them again.
- **The second review is scoped.** Its brief gives the first review's verdict and problems, the diff since the reviewed commit, and the first review's check results and logs. It checks that each blocking problem is fixed and reviews only that diff, without re-running what the diff does not touch.
- **Its own worktree.** The verifier runs every command in its own worktree, never the lead's or the person's checkout.
- **Progress.** The verifier shows its progress as one-line statuses on its own line in the agents widget (`send_message` with `deliver: "status"`), which reach no agent. When it cannot continue, it tells the lead why (`deliver: "blocked"`), and the lead resumes it or closes it: a review that ends without a verdict is recorded `interrupted` and ends the review: nothing more is fixed or reviewed, CI on the head is recorded as it is, and the draft stays with `review_failed`. Its findings come only in its final reply.

## Who can do what

| Agent | Model | Reads the code | Changes a checkout | Writes to the Git host |
| --- | --- | --- | --- | --- |
| Lead | Claude Opus 5.5 | Yes | In its own worktree, under the output folder's `worktrees/` | Pull requests, as drafts or ready, for approved areas only, and marking its own drafts ready |
| Reader | Claude Sonnet 5.5 | Yes | No: it has no shell and no write tool | No |
| Verifier | GPT-6.2 Astra, a different model family on purpose | Yes | Checks a commit out in its own worktree to run the checks; edits no file and never commits | No: it reads the draft with git, and replies to the lead |

Three rules are held by `extensions/gate.mjs`, which refuses the tool call, as well as by the instructions:

- **Only the lead commits, pushes or writes to the Git host.** A subagent's commit, push or `gh` command is refused, and so is a branch it would make. No subagent has a `write` or `edit` tool, and the gate refuses one should it be given: the verifier replies with its verdict and the lead writes it to `verification/`. What the verifier runs in its shell to check out a commit and run the checks is not confined.
- **Nothing is published without the person's approval.** A push names only `pq/<area>` branches, and it, `gh pr create --head pq/<area>` (with `--draft` or without) and `gh pr ready pq/<area>` run only after the review step returned an approval for that area's card. `gh pr ready` takes only that branch name: a number, a URL, no argument (the current branch) and `--undo` are refused. A report-only run has no approvals, so it publishes nothing. The only things written to the Git host are that pull request and marking it ready: a merge, a plain forced push, a push to any other branch, and every other `gh` write are refused.
- **The person's checkout is left as it is.** A command that changes a checkout (`commit`, `checkout`, `reset`, `clean` and the like) runs only in a worktree under the output folder's `worktrees/` directory. What a worktree shares with the checkout is the person's, and the plain ways to change it are refused: `git stash`, a write to the configuration or the remotes, a worktree on a branch that is not `pq/`, and deleting, renaming, copying over or moving a branch whose name does not start with `pq/`. The lead's own `write` and `edit` tools are not gated.

The gate reads `git` and `gh` by name, wherever they stand in a command outside quoted text, so a command hidden in a script, an alias or a variable is not seen, and not every way to move a branch is refused. The access a session holds is the boundary that cannot be talked around: the runtime's GitHub grant on the platform, or the person's own login in a local run.

A subagent's run ends when it replies. Only the lead's turns are continued until the summary is written.

## Package

| Path | What it is |
| --- | --- |
| `SYSTEM.md` | Trust, scope and the in-boundary rules |
| `agents/agent.yaml` | The lead: `ask_user_question`, `introspection_open`, `review_artifacts`, `show_artifact`, and the two subagents |
| `agents/pqc-reader.yaml` | Reads one area and replies with its notes; it cannot change anything |
| `agents/pqc-verifier.yaml` | Reviews a draft pull request it did not write, on a different model family, in its own worktree, and tries to show it fails; derives from the `code-reviewer` agent of `@introspection-ai/recipe-code-review` and adds the post-quantum checks |
| `skills/pq-connect` | Find or connect the code; set up the output where git never tracks it |
| `skills/pq-scan` | The method, `scan.mjs` (places to read, never source text), `owners.mjs` (each path read by one reader) and `validate.mjs` (the findings contract) |
| `skills/pq-review` | Grouping into at most eight areas, `cards.mjs`, which checks them and writes the cards, and the question on an independent review |
| `skills/pq-fix` | Fix, pull request, independent review, and `summary.mjs` |
| `skills/pq-targets` | What is at risk, the bands, and the migration target for each kind of use |
| `extensions/continue-until.mjs` | Keeps the lead's check going across turns until `summary.mjs` writes `summary.json`, up to 12 continuations (`MAX_CONTINUATIONS`). Registered for the lead alone; `lib/continue-until.mjs` is the same file as slack-coding-agent's, but with its own done signal |
| `extensions/gate.mjs` | Refuses a tool call that breaks one of the three rules above. It reads the approvals from the review's answers in the session's own record; the decisions are in `lib/gate.mjs` |

The scripts are plain Node.js with no dependencies, so the output files are checked by code rather than by the model: at most eight areas, each finding in one area, no source text or key material in a finding, and a `summary.json` another agent can read.

## Keeping the code inside the boundary

| Path the code could take | How it stays in |
| --- | --- |
| On their own machine | `introspection local --work-dir <their copy of this Recipe>`, run from inside their checkout, checks it in place. Nothing is cloned, and the results go to `.pq/` in that repository. |
| The data plane: sandbox, task files, conversations, telemetry | A BYOC or on-prem data plane in the customer's account ([Choose where your data runs](https://docs.introspection.dev/security)). |
| Model calls | The default, `llm_mode: managed`, sends them through Introspection's model gateway, outside the boundary. To keep them in, use `llm_mode: byok` and bind an `llm` endpoint inside the boundary (see [Use your own model endpoint](#use-your-own-model-endpoint-llm_mode-byok)). Locally, the model the person's Pi uses. |
| Observation extraction | Goes through Introspection's model gateway by default. **Ask Introspection to turn it off for the project.** |
| GitHub | The code already lives there (or on GitHub Enterprise Server inside the firewall). The agent reads it and writes only `pq/*` branches and pull requests, which describe their change and never the findings. |
| The results | Only in the output directory: the task's output files on the platform, or `.pq/` in the repository locally, which the agent adds to `.git/info/exclude` so no commit or push can carry it. Never in a commit, pull request, comment or memory. Cards and reports name places by path and line and never quote code. |
| Web and live systems | None. No web research and no probes of the organization's running systems: findings are `code` or `local_run`, never `live`. |

## Run it on your own machine

1. Install the Introspection CLI and Pi (once; needs Node.js 24 or later):

   ```bash
   npm install -g @introspection-ai/cli @earendil-works/pi-coding-agent
   pi auth login anthropic       # sign in with your Claude account, or add --api-key
   ```

   The first run installs the Recipes extension Pi needs; nothing else is required.

2. Make your own copy of this Recipe (once), in a folder that is not inside a git repository:

   ```bash
   cd ~/src
   introspection init post-quantum --template template-post-quantum
   ```

   `init` copies this template without its history into `~/src/post-quantum`, a repository of its own that you can change, commit and later deploy. Run it outside the repository you want checked: inside a git repository, `init` adds the Recipe to that repository instead. The template is private, so your git credentials must reach `introspection-recipes/template-post-quantum`.

3. Run it from inside the repository you want checked:

   ```bash
   cd ~/src/your-repo
   introspection local --work-dir ~/src/post-quantum -- "Check this repository for post-quantum risks"
   ```

   `--work-dir` only tells the CLI where the Recipe is; the agent checks the repository you are in, and nothing is cloned. Ask for "a report only" to change nothing, or name paths to leave out ("skip apps/legacy-vpn"): they are recorded in `run.json` and listed in `THREATS.md`. The results go to `.pq/` at the root of your repository, which the agent adds to `.git/info/exclude` so git never sees it; delete the folder when you are done. Pi also leaves a `.pi/` folder of its own session state in the directory it runs in; delete it too, or add it to your ignore list. The model is your local Pi configuration's. The verifier asks for `openai/gpt-6.2-astra`: if your Pi cannot reach it, answer **No, I have my own review process** when asked about an independent review, or set the verifier's `ai.model` in your copy to a model it can reach, ideally of a different family from the lead's.

## Deploy on the platform

Sign up, then connect GitHub to your organization, so the agent can read the repositories to check and open pull requests on them. In the dashboard, or:

```bash
introspection login
introspection open --integrations github --wait
```

The GitHub App must reach every repository you want checked.

### Start the Operator

Ask the Operator, in the dashboard chat or with `introspection operator`:

> Create a new recipe from `template-post-quantum` and deploy it.

Tell it which repositories to check. When the runtime is ready, start a chat on it: "Check my code for post-quantum risks".

### With the CLI

1. Create your own copy of this template, grant it the repository to check, and push it to GitHub:

   ```bash
   introspection init post-quantum --template template-post-quantum
   cd post-quantum

   REPO=your-org/your-repo   # the repository to check
   introspection repositories add "$REPO"
   sed -i.bak "s#your-org/your-repo#$REPO#" .introspection/post-quantum.yaml && rm .introspection/post-quantum.yaml.bak

   git add -A && git commit -m "chore: check $REPO"
   git remote add origin git@github.com:${REPO%%/*}/post-quantum.git   # an empty repository you created on GitHub
   git push -u origin main
   ```

   To check several repositories, add each one and list it under `runtime.github.repositories` in `.introspection/post-quantum.yaml`.

   Keep the name `post-quantum`, so the manifest stays `.introspection/post-quantum.yaml` and the `-r post-quantum` commands below match. The template is private, so your git credentials must reach `introspection-recipes/template-post-quantum`.

   The platform clones only what this grant names, and a task's `--repository` outside it is dropped. A repository connected later in a chat needs adding here and deploying again; the agent says so when it happens.

   The GitHub App must reach your new repository too: with access to selected repositories only, add it there.

2. Models: nothing to do. `llm_mode: managed` runs the agents on Introspection's managed models, so no credential or endpoint is bound. The models in `agents/*.yaml` must be ones the managed gateway serves. To use your own key or keep model calls inside your boundary, see [Use your own model endpoint](#use-your-own-model-endpoint-llm_mode-byok).

3. Turn on required-review branch protection on every branch the agent can push to: a token with `contents: write` and `pull_requests: write` could otherwise merge.
4. `introspection check`, then `introspection runtimes create` from your copy to create the runtime and its first version. Later versions build from each push to your default branch. Start a chat on the runtime: "Check my code for post-quantum risks".

## Use your own model endpoint (`llm_mode: byok`)

Optional. With `llm_mode: managed`, the agent's model calls, and so the source it reads, go through Introspection's model gateway. To send them only to an endpoint you choose, set `llm_mode: byok` in your copy's manifest and bind the endpoint:

```bash
introspection bindings credentials create --name ANTHROPIC_API_KEY --from-env ANTHROPIC_API_KEY -r post-quantum
introspection bindings endpoints create --kind llm --name anthropic \
  --endpoint-url https://<model endpoint inside your boundary> \
  --header 'x-api-key=${ANTHROPIC_API_KEY}' -r post-quantum
```

Set `ai.model` in `agents/*.yaml` to match the endpoint's provider. The verifier (`agents/pqc-verifier.yaml`) derives from the `code-reviewer` agent of [`@introspection-ai/recipe-code-review`](https://www.npmjs.com/package/@introspection-ai/recipe-code-review), a peer dependency the platform provides beside Recipes. Its review method comes from that companion's `code-review` skill: read-only, in its own worktree, with checks sized to the change, a severity on each problem, a scoped second review and a JSON verdict. The file adds only the model and the post-quantum checks. It runs on `openai/gpt-6.2-astra`, a different model family from the lead on purpose, so its review does not share the author's blind spots. To change it, set `ai.model` in `agents/pqc-verifier.yaml`, the derived agent, to a model your endpoint serves, of another family where it serves one, and keep `thinking_level: medium` beside it: setting `ai` replaces the base's whole `ai` block. Or answer **No, I have my own review process** when the agent asks about an independent review. The mode is fixed when a version is built, so a change applies from the next version built from your default branch.

## Develop

```bash
npm test               # the scripts' and the extensions' tests
introspection check    # needs Node.js 24
```

## Limits

- **Run end to end so far:** in a staging sandbox on Introspection's managed models, against a small sample repository; and on one machine with the person's own model key, against one real codebase. **Not yet run:** on a customer's own data plane, with a customer's model endpoint bound on the platform, from another agent, or on a codebase its authors did not write.
- The scanner finds places to read. It misses algorithms a library picks by default, configuration generated at build time, and anything outside the tree, which is why the readers and the local run exist.
- Without live observation, a finding says what the code does, not what a deployment runs.
- A passing verifier shows the change passes the repository's checks and the verifier's attempts to break it, not that the migration is complete. With **No, I have my own review process**, no verifier runs and CI is not awaited: the pull request has passed only the lead's own checks until your review tools read it.

## Credits

The shape of the scan, one lead with six helpers on fixed areas, one finding per distinct fact, three bands kept small, and "test the unchanged code before changing it", follows the method Factory published and measured in [Factory-AI/migrate-post-quantum](https://github.com/Factory-AI/migrate-post-quantum) (MIT). The text and code here are written for this Recipe. The clone and pull-request mechanics come from [`slack-coding-agent`](https://github.com/introspection-recipes/slack-coding-agent).

## License

Apache-2.0.

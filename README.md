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
    review -- "approved: a code change" --> fix
    fix["FIX<br/>The lead tests the unchanged code, then<br/>changes it in its own worktree and runs the checks"]
    fix --> gate{"GATE<br/>Is this area approved?"}
    gate -- no --> refused(["Refused"])
    gate -- yes --> draft(["Draft pull request opened on pq/area"])
    draft --> ci["CI<br/>The lead confirms the draft and waits for its checks,<br/>at most 60 minutes and two fixes for a failure the change caused"]
    ci -- "still failing, or running<br/>after 60 minutes" --> held(["Left a draft, checks_failed or checks_pending,<br/>with a link to its checks"])
    ci -- "green" --> choice{{"Asked at the first green CI, and the answer holds:<br/>would you like a different model<br/>to review it before it's marked ready?"}}
    choice -- "No, I have my own review process" --> marked(["Marked ready for review.<br/>A person merges"])
    choice -- "Yes, review first" --> verify[["REVIEWER, the Recipes library's built-in one<br/>GPT-6.2 Astra by default<br/>reads the brief, runs nothing, changes nothing"]]
    verify -- "a blocking problem" --> refix["The lead checks each blocking problem, fixes<br/>the confirmed ones with new commits,<br/>and lists the minor ones for the person"]
    refix --> verify2[["SECOND REVIEW, the last<br/>checks the blocking problems are fixed<br/>and reviews only the new diff"]]
    verify -- "no blocking problem,<br/>or interrupted: no more fixes" --> green{"CI on the final commit,<br/>whatever the review found"}
    verify2 --> green
    green -- "review passed, CI green" --> marked
    green -- "CI failing, or still running<br/>after 60 minutes" --> draftci(["Left a draft,<br/>checks_failed or checks_pending"])
    green -- "a blocking problem stands,<br/>or the review was interrupted" --> kept(["Left a draft, review_failed,<br/>with what is still open"])
```

Each card is an outcome the person approves, not a mechanism: what will hold afterwards, where in the code, what changes, what keeps working for clients that have not changed, what they would still do themselves (generate a key, deploy), and how it is checked.

Each approved change follows the Recipes library's shared pull-request flow, the `review` skill's "From pull request to ready". The lead's tools in `extensions/lib/tools.mjs` do its Git and Git-host steps (`prepare_area`, `publish_area`, `wait_ci`, `write_brief`, `record_review`, `mark_ready`, `write_summary`), so the lead spends its attention on the cryptography; where a tool fails on something in the environment, the lead does that step itself, and the gate still checks it.

- **A draft first.** Each pull request opens as a draft on `pq/<area>`, and the lead confirms it exists at the commit it pushed.
- **CI before anything else.** The lead waits for the draft's checks, 15 minutes at a time and at most 60 minutes in all, and fixes a failure the change caused with a new commit, at most two. A failure is recorded as pre-existing, and not fixed, only when the same check fails the same way on the base branch. A pull request that shows no checks yet is not taken to have none: the lead polls `gh pr checks` every 20 seconds for at most 3 minutes, and records `none` only when no check registers and no workflow runs on pull requests. When CI is still failing or running at the end, the pull request stays a draft, `checks_failed` or `checks_pending`, nothing is asked and no review starts, and the lead gives the link to its checks.
- **Then one question.** Once a pull request's CI is green, the lead asks once whether a different model should review it before it is marked ready, and the answer holds for the rest of the run. **No, I have my own review process** marks it ready (`verifier` `skipped`), for teams whose existing reviewers, including any AI review agents, take it from there. **Yes, review first**, or no answer, starts a review.
- **The review.** The reviewer is the Recipes library's built-in one, started with the agent tool's `review` action, on GPT-6.2 Astra by default: a different model family from the lead on purpose, so its review does not share the author's blind spots. It reads the brief and the changed files, runs no commands and changes nothing, so the brief `write_brief` writes carries what it weighs: the card, the diff, the checks the lead ran on the change and on the unchanged repository, the scanner's comparison, and the rules the change follows. It replies with each problem as `blocking` (wrong or broken behaviour, a false claim, a security issue, a check the change makes fail, or a piece the card promised that is missing) or `minor`; a review fails only on a blocking one. The lead checks each blocking problem against the code, fixes the confirmed ones with new commits, and has it reviewed once more, scoped to the diff since: at most two reviews, never a third. Minor problems are listed for the person. `record_review` keeps each reply unchanged in `verification/`. A review that ends without a verdict is recorded `interrupted` and ends the review: nothing more is fixed or reviewed, and the draft stays with `review_failed`.
- **Ready only when green.** After the last review the lead checks CI again on the final commit. A draft is marked ready only when the review passed and every required check passed, was skipped, or fails the same way on the base branch; otherwise it stays a draft, with `checks_failed`, `checks_pending` or `review_failed`.

`decisions.json` and `summary.json` record each pull request's outcome, the review (`pass`, `fail`, `interrupted`, `skipped`, or none when CI was never green) and its CI state on its final commit (`pass`, `fail`, `pending` or `none`).

## Who can do what

| Agent | Model | Reads the code | Changes a checkout | Writes to the Git host |
| --- | --- | --- | --- | --- |
| Lead | Claude Opus 5.5 | Yes | In its own worktree, under the output folder's `worktrees/` | Pull requests, as drafts or ready, for approved areas only, and marking its own drafts ready |
| Reader | Claude Sonnet 5.5 | Yes | No: it has no shell and no write tool | No |
| Reviewer | GPT-6.2 Astra by default: the Recipes library's built-in reviewer, a different model family on purpose | Yes, what the brief names | No: it runs no commands and has no write tool | No: it replies to the lead |

Three rules are held by `extensions/post-quantum.mjs`, which refuses the tool call, as well as by the instructions:

- **Only the lead commits, pushes or writes to the Git host.** A subagent's commit, push or `gh` command is refused, and so is a branch it would make. No subagent has a `write` or `edit` tool, and the gate refuses one should it be given: the reviewer replies with its verdict and the lead records it with `record_review`. The gate tells the lead from a subagent by its session, not by its name, so the Recipes library's built-in reviewer is refused `gh` like any other subagent; it has no shell in any case.
- **Nothing is published without the person's approval.** A push names only `pq/<area>` branches, and it, `gh pr create --head pq/<area>` (with `--draft` or without), `gh pr edit pq/<area>` of the title and body, and `gh pr ready pq/<area>` run only after the review step returned an approval for that area's card, whether the lead's tools run them or the lead does. `gh pr edit` and `gh pr ready` take only that branch name: a number, a URL, no argument (the current branch) and `--undo` are refused. A report-only run has no approvals, so it publishes nothing. The only things written to the Git host are that pull request, its title and body, and marking it ready: a merge, a plain forced push, a push to any other branch, and every other `gh` write are refused.
- **The person's checkout is left as it is.** A command that changes a checkout (`commit`, `checkout`, `reset`, `clean` and the like) runs only in a worktree under the output folder's `worktrees/` directory. What a worktree shares with the checkout is the person's, and the plain ways to change it are refused: `git stash`, a write to the configuration or the remotes, a worktree on a branch that is not `pq/`, and deleting, renaming, copying over or moving a branch whose name does not start with `pq/`. Once `run.json` names the checkout, the lead's own `write` and `edit` are refused inside it, except in the output folder; a write through a shell command is not seen.

The gate reads `git` and `gh` by name, wherever they stand in a command outside quoted text. Quoted text and heredocs are never read as commands: where a command names a shell or a `.sh` file and its text mentions `git` or `gh`, the whole command is refused, so `bash -c "git status"` is told to run git directly. A command hidden in a script written earlier, an alias or a variable is not seen, and not every way to move a branch is refused. The access a session holds is the boundary that cannot be talked around: the runtime's GitHub grant on the platform, or the person's own login in a local run.

A subagent's run ends when it replies. Only the lead's turns are continued until the summary is written.

## Package

| Path | What it is |
| --- | --- |
| `SYSTEM.md` | Trust, scope and the in-boundary rules |
| `agents/agent.yaml` | The lead: `ask_user_question`, `introspection_open`, `review_artifacts`, `show_artifact`, and the reader subagent, which gives it the agent tool and its `review` action |
| `agents/pqc-reader.yaml` | Reads one area and replies with its notes; it cannot change anything |
| `skills/pq-connect` | Find or connect the code; set up the output where git never tracks it |
| `skills/pq-scan` | The method, `scan.mjs` (places to read, never source text), `owners.mjs` (each path read by one reader) and `validate.mjs` (the findings contract) |
| `skills/pq-review` | Grouping into at most eight areas, and `cards.mjs`, which checks them and writes the cards |
| `skills/pq-fix` | The fix and its pull request through the lead's tools, `body.mjs` (the pull request's body from the lead's fields) and `summary.mjs` |
| `skills/pq-targets` | What is at risk, the bands, and the migration target for each kind of use; `references/` holds what each product and version supports |
| `extensions/continue-until.mjs` | Keeps the lead's check going across turns until `write_summary` or `summary.mjs` writes `summary.json`, up to 12 continuations (`MAX_CONTINUATIONS`). Registered for the lead alone; `lib/continue-until.mjs` is the same file as slack-coding-agent's, but with its own done signal |
| `extensions/post-quantum.mjs` | Refuses a tool call that breaks one of the three rules above, and registers the lead's tools. It reads the approvals from the review's answers in the session's own record; the gate's decisions are in `lib/gate.mjs`, the tools in `lib/tools.mjs` |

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
   npm install -g @introspection-ai/cli
   introspection setup           # installs Pi and the Recipes extension
   pi auth login anthropic       # sign in with your Claude account, or add --api-key
   ```

   Instead of signing Pi in, you can set the model provider's key in the shell that runs `introspection local`, such as `ANTHROPIC_API_KEY`.

2. Make your own copy of this Recipe (once), in a folder that is not inside a git repository:

   ```bash
   cd ~/src
   introspection init post-quantum --template template-post-quantum
   ```

   `init` copies this template without its history into `~/src/post-quantum`, a repository of its own that you can change, commit and later deploy. Run it outside the repository you want checked: inside a git repository, `init` adds the Recipe to that repository instead.

3. Run it from inside the repository you want checked:

   ```bash
   cd ~/src/your-repo
   introspection local --work-dir ~/src/post-quantum -- "Check this repository for post-quantum risks"
   ```

   `--work-dir` only tells the CLI where the Recipe is; the agent checks the repository you are in, and nothing is cloned. Ask for "a report only" to change nothing, or name paths to leave out ("skip apps/legacy-vpn"): they are recorded in `run.json` and listed in `THREATS.md`. The results go to `.pq/` at the root of your repository, which the agent adds to `.git/info/exclude` so git never sees it; delete the folder when you are done. Pi also leaves a `.pi/` folder of its own session state in the directory it runs in; delete it too, or add it to your ignore list. The agents run on the models their `agents/*.yaml` name (`anthropic/claude-opus-5-5` for the lead, `anthropic/claude-sonnet-5-5` for the readers), so Pi needs that provider's key. The reviewer is the Recipes library's built-in one, on `openai/gpt-6.2-astra` by default: if your Pi cannot reach it, answer **No, I have my own review process** when asked about an independent review, or name a model it can reach in the review call, as [Use your own model endpoint](#use-your-own-model-endpoint-llm_mode-byok) says, ideally of a different family from the lead's.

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

   Keep the name `post-quantum`, so the manifest stays `.introspection/post-quantum.yaml` and the `-r post-quantum` commands below match.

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

Set `ai.model` in `agents/*.yaml` to match the endpoint's provider. The reviewer is the Recipes library's built-in one, on its default `openai/gpt-6.2-astra`, a different model family from the lead on purpose, so its review does not share the author's blind spots. To use a model your endpoint serves, of another family where it serves one, add `"model": "<provider>/<model_id>"` to the review call in `skills/pq-fix/SKILL.md`, or answer **No, I have my own review process** when the agent asks about a review. The mode is fixed when a version is built, so a change applies from the next version built from your default branch.

## Develop

```bash
npm test               # the scripts' and the extensions' tests
introspection check    # needs Node.js 24
```

A passing `check` is not proof that the agent behaves: run the Recipe on a git copy of `test/fixtures/sample-service`, from inside that copy, with `introspection local --work-dir <this Recipe> -p "Check this repository for post-quantum risks. A report only."`, and read what it wrote to `.pq/`.

`skills/pq-targets/SKILL.md` holds the rules a change must meet, which hold for years. What a product or version supports goes stale within months, so it goes in `skills/pq-targets/references/`, one file per product, linked from the References table in `SKILL.md`.

## Limits

- **Run end to end so far:** in a staging sandbox on Introspection's managed models, against a small sample repository; and on one machine with the person's own model key, against one real codebase. **Not yet run:** on a customer's own data plane, with a customer's model endpoint bound on the platform, from another agent, or on a codebase its authors did not write.
- The scanner finds places to read. It misses algorithms a library picks by default, configuration generated at build time, and anything outside the tree, which is why the readers and the local run exist.
- Without live observation, a finding says what the code does, not what a deployment runs.
- A passing review shows the reviewer found no blocking problem in the brief and the changed files, not that the migration is complete; it runs no checks itself, and relies on the output the lead gives it and on CI. With **No, I have my own review process**, no review runs: the pull request has passed CI and the lead's own checks until your review tools read it.

## Credits

The shape of the scan, one lead with six helpers on fixed areas, one finding per distinct fact, three bands kept small, "test the unchanged code before changing it", and a `SKILL.md` that routes to topic files for the detail, follows the method Factory published and measured in [Factory-AI/migrate-post-quantum](https://github.com/Factory-AI/migrate-post-quantum) (MIT). The text and code here are written for this Recipe. The clone and pull-request mechanics come from [`slack-coding-agent`](https://github.com/introspection-recipes/slack-coding-agent).

## License

Apache-2.0.

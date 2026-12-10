---
name: pq-fix
description: "Last step of a post-quantum check: for each area the person approved, test the unchanged code, make the change in the area's worktree, publish it as a draft pull request, and take it to ready after CI and, if the person wants one, a review by a different model. Then write summary.json."
---

# Post-quantum: fix, open the pull request, review it

The tools do the Git and Git-host work, so spend your attention on the change:

- `prepare_area` makes the area's worktrees, the unchanged code and the `pq/<area id>` branch;
- `publish_area` commits, pushes, and opens or updates the draft, writing its body from the fields you pass;
- `wait_ci` waits for the draft's checks and records their state;
- `write_brief` writes the review brief, and `record_review` records the person's answer and each review's reply;
- `mark_ready` marks the draft ready when its conditions hold, and otherwise says what is unmet;
- `write_summary` writes `summary.json`.

When a tool fails on something in this environment (a git or gh error it returns), do that step yourself with `git` or `gh`, the way the error suggests, then carry on with the tools. The gate still checks what you run.

An approved `human_task` area gets its steps written into `$OUT/remediation/<area-id>.md` for the person, and an approved `wait` area its review date; neither changes the repository.

## Before the first change

- **Plan the pull requests together.** List the files each approved area will change. Two areas that change the same file become one pull request; never two open pull requests that conflict.
- **Check what is already open.** `gh pr list --state open` and the remote's `pq/` branches: when an open pull request already makes an area's change, or touches the same files, open nothing for that area. Record it `blocked` in `decisions.json` with its link.
- **Choose the checks.** From `$OUT/checks.json`, take the commands that cover the paths each area changes. Run `cheap` ones locally, cheapest first; a `slow` one only when nothing cheaper covers the change; leave an `expensive` one (an image build, a stack) to the CI workflow that already runs it, and name that workflow in the pull request.

## For each approved `pull_request` area

1. **Prepare.** Call `prepare_area`. It returns the base worktree (the unchanged code) and the area's worktree. Change files only in the area's worktree.
2. **Test the unchanged code first.** Read the area's findings again in the base worktree and check whether the requirement is already met, for example a runtime that already offers the hybrid group. If it is, change nothing: write the evidence (the command, its output, the versions) to `$OUT/remediation/<area-id>.md` and record `not_needed`. Otherwise run the checks you chose in the base worktree, saving each one's output to `$OUT/logs/<area-id>/base/<name>.log`.
3. **Check the target is reachable.** Confirm from the installed versions and their documentation that the library, runtime or proxy supports the target. If a blocker stands, do only the part that does not depend on it, often making the algorithm configurable, and record the rest as waiting.
4. **Make the change**, following `pq-targets`: change only what the card says; add before switching, readers before writers; apply it everywhere the setting lives, so a second listener or an older protocol version does not bypass it. Keep the classical algorithm working beside the new one behind one switch, with today's behaviour as the default, and mark the classical path for its removal, as `pq-targets`' Transition window says. Add tests that fail without the change, one for each setting of the switch: classical only, both, post-quantum only, and a disallowed algorithm refused.
5. **Run the checks** in the area's worktree, saving each one's output to `$OUT/logs/<area-id>/head/<name>.log`, and the tests the change added. A failure you did not cause is recorded, never hidden or skipped.
6. **Publish** with `publish_area`, passing the commit message in the repository's convention and the fields. The body says what changed, the switch and its default, the order to deploy and flip it, the checks that ran, how to roll back by configuration, what a person must still do, and when and how the classical path is removed. It never holds the findings, the threats, other areas, or weaknesses the change does not touch: a pull request describes its change, not the audit. Call it again after each later commit; it updates the body too.
7. **Wait for CI** with `wait_ci`, calling it again while it returns `pending`, up to 60 minutes in all. Fix a failure the change caused with a new commit, at most two, publishing each, never force-pushing. A check that fails the same way on the default branch is pre-existing: `publish_area` lists those it finds.
8. **Ask once, when the first pull request's CI is green,** with `ask_user_question`, naming it: "#N is a draft and its CI is green. Would you like a different model to review it before it's marked ready?", with "Yes, review first" and "No, I have my own review process". Record the answer with `record_review` (`independent_review`); it holds for the rest of the run. With no answer, or no one to ask, take Yes.
9. **Review**, on Yes. Call `write_brief`, then start the agent tool's `review` action with `{"action": "review", "prompt": "<the prompt write_brief returned>", "wait": true}`, leaving `model` out: the default is another family from yours. A deployment whose model endpoint does not serve it names one that it does, as `"model": "<provider>/<model_id>"`. Pass the reply to `record_review` unchanged. Check each blocking problem against the code, fix the confirmed ones with new commits, publish, wait for CI, and have the commits since reviewed once more: `write_brief` with `since` set to the commit the first review read. At most two reviews. List minor problems, and why each problem you found does not hold, in `$OUT/verification/<area-id>.md`. A review that ends without a verdict is recorded with `record_review` as `interrupted`, with why; that ends the review and its repair for the area: push nothing more and leave the draft.
10. **Mark ready** with `mark_ready`. Where it lists what is unmet, the pull request stays a draft and the tool records why; tell the person in one line, with the link.

Never merge, enable auto-merge, mark ready a pull request this run did not open, or push to the default branch.

`decisions.json` holds the person's decision for each area beside its outcome. The tools record a pull request's outcome; record the others yourself: `not_needed`, `blocked` (with `reason`, in words), `human_task` or `waiting`.

```json
{
  "independent_review": true,
  "A1": { "decision": "approved", "comment": null, "outcome": "pr_open", "pull_request": "https://github.com/owner/name/pull/12", "verifier": "pass", "ci": "pass", "preexisting_failures": ["docs-links"] },
  "A2": { "decision": "approved", "comment": null, "outcome": "pr_draft", "pull_request": "https://github.com/owner/name/pull/13", "ci": "pending", "reason": "checks_pending" }
}
```

## Summary

Set `run_status` in `run.json` to `complete`, or `incomplete` with a `reason`, then call `write_summary` (or run `node "<this skill's directory>/summary.mjs" "$OUT"` where the tool is not there). It refuses a combination of answer, outcome, review and CI state the flow above does not produce, and says which; fix the record it names. Another agent reads `summary.json`. Never write it by hand.

**Interactive**: end with `show_artifact` on `$OUT/THREATS.md`, and a reply of a few lines: the counts, each pull request with its area's title and whether it is ready or a draft and why, and what is left for the person.

## Done when

Every approved area has one pull request that conflicts with no other (ready, or a draft with what is still open), a no-change result with evidence, a person's steps, or a recorded blocker; `summary.json` is written; and nothing about the audit left `$OUT`.

---
name: pq-fix
description: "Last step of a post-quantum check: for each area the person approved, test the unchanged code, make the change on its own branch and open its pull request. When the person chose an independent review, it opens as a draft, its CI checks are awaited, a pqc-verifier subagent on a different model tries to break it, confirmed blocking problems are fixed and reviewed once more, and only then, with CI green on its final commit, is it marked ready. Then write summary.json."
---

# Post-quantum: fix, open the pull request, review it

One branch and one pull request per approved area of kind `pull_request`. An approved `human_task` area gets its steps written into `$OUT/remediation/<area-id>.md` for the person, and an approved `wait` area its review date; neither changes the repository.

## Before the first change

- **Work in your own worktree.** `git worktree add` a directory under `$OUT/worktrees/`, never the person's own working tree, and make every branch there. Never switch branches, stash or commit in the checkout the person is using. The stash is shared with that checkout, so never stash in a worktree either: to run the unchanged code beside your change, add a second worktree at the base commit with `--detach`. Git's configuration is shared too: name who commits with `git -c user.name=… -c user.email=… commit`, never `git config`.
- **Plan the pull requests together.** List the files each approved area will change. Two areas that change the same file become one pull request, or the second is based on the first's branch and says so; never two open pull requests that conflict.
- **Choose the checks before changing anything.** From `$OUT/checks.json`, take the commands that cover the paths each area changes. Run `cheap` ones locally, the cheapest first; run a `slow` one only when nothing cheaper covers the change; leave an `expensive` one (an image build, a stack) to the CI workflow that already runs it, and name that workflow in the pull request. Build at most one image per area, and only when no cheaper check shows the requirement. Wait on a long command with its own timeout, never with `sleep`.
- **Check what is already open.** `gh pr list --state open` and the remote's `pq/` branches: when an open pull request already makes an area's change, or touches the same files, open nothing for that area. Name the pull request to the person and record `blocked` with its link. Never close or edit a pull request, and never push to one you did not open in this run.

## For each approved area

1. **Test the unchanged code first.** Read the area's findings again at the current commit and check whether the requirement is already met, for example a runtime upgrade that already offers the hybrid group. If it is, change nothing: write the evidence (the command, its output, the versions) to `$OUT/remediation/<area-id>.md` and record `not_needed`. Propose any extra separately, as a note. Otherwise run the checks you chose on the unchanged code, in a worktree at the base commit, and save each one's output to `$OUT/logs/<area-id>/base/<name>.log`: the verifier reads these logs for the base, and never runs those checks again.
2. **Check the target is reachable.** Confirm from the installed versions and their documentation that the library, runtime or proxy supports the target. If a blocker stands, do only the part that does not depend on it, often making the algorithm configurable, and record the rest as waiting.
3. **Make the change** on `pq/<area-id>` from the default branch, following `pq-targets`: change only what the card says; add before switching, readers before writers; apply it everywhere the setting lives, so a second listener or an older protocol version does not bypass it. Keep the classical algorithm working beside the new one behind one switch, with today's behaviour as the default, and mark the classical path for its removal, as `pq-targets`' Transition window says. Add tests that fail without the change, one for each setting of the switch: classical only, both, post-quantum only, and a disallowed algorithm refused.
4. **Run the checks you chose** from `checks.json` for the paths you changed, and follow its contribution rules for commit messages and pull request titles; the branch is always `pq/<area-id>`. A failure you did not cause is recorded, never hidden or skipped.
5. **Open the pull request.** Commit, push the branch, and open it with `gh pr create --head pq/<area-id>`: as a draft (`--draft`) when `independent_review` in `decisions.json` is `true`, ready for review when it is `false`; when it is missing, as when the question was never answered, take `true`. Open each pull request once: before `gh pr create`, check none is open for the branch already. Its title and body say what changed, the switch and its default, the order to deploy it and flip the switch in, the checks that ran, how to roll back (by configuration, without a revert), what a person must still do, and a "Removing the classical path" section: when it is safe and what the follow-up change deletes. They never contain the findings, the threats, other areas, or file-level descriptions of weaknesses the change does not touch: a pull request describes its change, not the audit. When it opens as a draft, first read the base branch's latest CI (`gh run list --branch <base> --limit 20 --json workflowName,conclusion,headSha`) and name each workflow already failing there under "Pre-existing failures" in the body: the body is written only once, so a check that later fails the same way is explained there already.
6. **No independent review** (`independent_review` is `false`). The person chose to have it opened ready, because their own review process, often with AI review agents of its own, picks a pull request up once it is ready. Start no verifier, and do not wait for its checks. Record `pr_open` with the link, `verifier` `skipped` and `ci` `not_awaited`.
7. **Independent review** (`independent_review` is `true`). **First, confirm the draft exists.** After `gh pr create --draft`, run `gh pr view pq/<area-id> --json url,isDraft,headRefOid`. Record its `url` as the pull request's link, and check `headRefOid` is the commit you pushed (`git rev-parse HEAD` in your worktree). When no pull request is found, or its head is another commit, record `blocked` with the reason in `reason`, and stop for that area.
8. **Wait for the draft's CI.** Run `gh pr checks pq/<area-id> --watch --fail-fast` with the bash tool's timeout at 15 minutes (900 seconds), never a `sleep` loop. Start the review when the checks finish or the 15 minutes pass, whichever comes first: the verifier should not spend its review on what CI catches, but a repository whose CI builds images can take 30 to 60 minutes, and the review need not wait that long. When `gh pr checks` reports no checks on the pull request, say so, record `ci` `none`, and go straight to the review.
9. **When a check fails**, read its log yourself: `gh run view <run-id> --log-failed`, with the run id from the check's link (`gh pr checks pq/<area-id> --json name,state,link`).
   - A failure the change caused: fix it with a new commit on the same branch, never a forced push or a rewrite of what is pushed; push, and wait for the checks again as in step 8. A fix made before the first review is reviewed by it; one made after it is reviewed by the second review (step 11).
   - A failure the change did not cause, because the same check fails the same way on the base branch (`gh run list --branch <base> --workflow <name> --limit 5 --json conclusion,headSha`), or it is plainly unrelated or flaky: do not "fix" it. Add the check's name to `preexisting_failures` in `decisions.json`, and tell the person; the pull request body names it under "Pre-existing failures" when the base branch already failed it before the draft opened (step 5).
10. **The review.** Start a `pqc-verifier` subagent on the draft. Make every `gh` call yourself: the verifier reads the draft with git, never `gh`. It runs on a different model family from yours, so its review does not share the author's blind spots. It did not write the change, and tries to show the requirement is not met. It changes nothing, and replies with its verdict as JSON (`area`, `commit`, `verdict` `pass` or `fail`, `checks` with their logs, and `problems`, each with its place as path:line, a suggested fix and a `severity`, `blocking` or `minor`). The verdict is `fail` only when a blocking problem stands. Its brief gives:
    - the card and its findings;
    - the branch, the pull request's link and base branch, and its head commit;
    - a worktree path for it under `$OUT/worktrees/`, its own and never yours: it runs every command in that worktree only, never in yours or the person's checkout;
    - the logs of the checks you ran on the unchanged code in step 1, so it does not run them again.

    Write that reply to `$OUT/verification/<area-id>.json` yourself, unchanged.

    While it works, it reports progress as one-line `send_message` statuses on its own line in the agents widget; they need nothing from you, and it sends no finding before its reply. When it sends `blocked: <reason>`, the review cannot continue: resume it with the agent tool's `message` once you have dealt with the reason, or close it, record the area `pr_draft` with `verifier` `fail` and `reason` `review_failed`, and note why in `$OUT/verification/<area-id>.md`.
11. **At most two reviews per area, in total: the first, and one more after fixes.** There is never a third, whatever the second finds.
    - **On `pass`** go to step 12. List any minor problems for the person, in `$OUT/verification/<area-id>.md` and your reply: the body is written once, and `gh pr edit` is refused.
    - **On `fail`**, check each blocking problem against the code yourself. Fix the ones you confirm with new commits on the same branch, never a forced push or a rewrite of what is pushed, and push. A minor problem never starts a review: fix it in the same commit when that is trivial, otherwise list it for the person as above. For each problem you find does not hold, note why in `$OUT/verification/<area-id>.md`.
    - **Then the second review, the last.** Start a new `pqc-verifier` on the new head commit, since a verifier that has replied gives the same verdict again, with a scoped brief: everything the first brief gave, and that this is the second review; the first review's verdict and problems; the commit it reviewed, and the change since then (`git diff <reviewed>..<head>`); and the first review's check results with their log paths. It checks that each earlier blocking problem is fixed and reviews only the new diff, without re-running what that diff does not touch. Write its reply to `$OUT/verification/<area-id>.2.json`, unchanged. After it, push no more commits: a pass with green CI is marked ready (step 13), anything else stays a draft (step 14), and its minor problems are listed for the person as above.
12. **Before marking it ready, confirm CI on its final commit.** Check `gh pr view pq/<area-id> --json headRefOid` is the last commit you pushed, then run `gh pr checks pq/<area-id>`. While that commit's checks are still running, wait again with `--watch --fail-fast`, bounded at 15 minutes the same way. Mark it ready only when every required check passed (`gh pr checks pq/<area-id> --required`; every check, when the repository marks none required). A skipped check is fine, and so is one that fails the same way on the base branch, recorded in `preexisting_failures`. A check that fails because of the change is fixed as in step 9 only before the second review, which then reviews the fix; after the second review it is not fixed, and the pull request stays a draft. Record the state on the final commit in `ci`: `pass`, `fail`, `pending` or `none`.
13. **On `pass` with CI green** (`ci` `pass` or `none`), mark the pull request ready with `gh pr ready pq/<area-id>`, and record `pr_open` with the link and `verifier` `pass`.
14. **Otherwise it stays a draft.** Never mark a pull request ready without a passing review and green CI on its final commit. Record `pr_draft` with the link, and the first `reason` that holds:
   - `checks_failed`, with `ci` `fail`: a check fails because of the change, and the second review has already run;
   - `checks_pending`, with `ci` `pending`: the final commit's checks were still running after 15 minutes;
   - `review_failed`, with `verifier` `fail`: a blocking problem still stands after the second review; the problems still standing are in its verification file.

   Tell the person what is left open.
15. **Without the subagent tool**, confirm the draft and wait for its checks as above, then review the draft yourself as the verifier's instructions say, and fix what you confirm. Leave it a draft, because nobody independent reviewed it, and record `pr_draft` with the link, `verifier` `self_review`, `reason` `self_review`, and the CI state on its final commit in `ci`.

Never merge, enable auto-merge, mark ready a pull request this run did not open, or push to the default branch.

Write each outcome into `$OUT/decisions.json` beside the person's decision:

```json
{
  "independent_review": true,
  "A1": { "decision": "approved", "comment": null, "outcome": "pr_open", "pull_request": "https://github.com/owner/name/pull/12", "verifier": "pass", "ci": "pass", "preexisting_failures": ["docs-links"] },
  "A2": { "decision": "approved", "comment": null, "outcome": "pr_draft", "pull_request": "https://github.com/owner/name/pull/13", "verifier": "pass", "ci": "pending", "reason": "checks_pending" }
}
```

`outcome` is `pr_open` (ready for review), `pr_draft` (left a draft: CI did not pass on its final commit, the review still failed, or no independent reviewer ran), `not_needed`, `blocked`, `human_task` or `waiting`. `verifier` is `pass`, `fail`, `self_review` or `skipped` (the person chose to open pull requests ready). `ci` is the state of the pull request's checks on its final commit: `pass`, `fail`, `pending` (still running at the time limit), `none` (the repository runs no checks on it) or `not_awaited` (opened ready, without waiting). A `pr_draft` has a `reason`: `checks_failed`, `checks_pending`, `review_failed` or `self_review`; a `blocked` area says why in `reason`, in words. `preexisting_failures` lists the checks that fail the same way on the base branch, accepted and not fixed. `verifier` is the verdict of the last review: `$OUT/verification/<area-id>.2.json` after a second review, `$OUT/verification/<area-id>.json` otherwise.

## Summary

Set `run_status` in `run.json` to `complete`, or `incomplete` with a `reason`, then:

```sh
node "<this skill's directory>/summary.mjs" "$OUT"
```

It writes `$OUT/summary.json` from the validated files: the counts by band, the person's choice of an independent review, and each area's title, band, decision, outcome, pull request, review, the number of reviews and the blocking and minor problems the last one left, CI state, a draft's reason and the pre-existing failures. It refuses a verification file whose problems lack a severity, or whose verdict does not follow from them. Another agent reads this file. Never write it by hand.

**Interactive**: end with `show_artifact` on `$OUT/THREATS.md`, and a reply of a few lines: the counts, each pull request with its area's title and whether it is ready or a draft and why, and what is left for the person.

## Done when

Every approved area has one pull request that conflicts with no other (ready after a passing review with CI green on its final commit, ready without either when the person chose that, or a draft with what is still open), a no-change result with evidence, a person's steps, or a recorded blocker; `summary.json` is written; and nothing about the audit left `$OUT`.

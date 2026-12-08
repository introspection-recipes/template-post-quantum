---
name: pq-fix
description: "Last step of a post-quantum check: for each area the person approved, test the unchanged code, make the change on its own branch, open it as a draft pull request, and take it to ready with the review skill's 'From pull request to ready': CI first, then the person's choice of a review by a different model. Then write summary.json."
---

# Post-quantum: fix, open the pull request, review it

One branch and one pull request per approved area of kind `pull_request`. An approved `human_task` area gets its steps written into `$OUT/remediation/<area-id>.md` for the person, and an approved `wait` area its review date; neither changes the repository.

## Before the first change

- **Work in your own worktree.** `git worktree add` a directory under `$OUT/worktrees/`, never the person's own working tree, and make every branch there. Never switch branches, stash or commit in the checkout the person is using. The stash is shared with that checkout, so never stash in a worktree either: to run the unchanged code beside your change, add a second worktree at the base commit with `--detach`. Git's configuration is shared too: name who commits with `git -c user.name=… -c user.email=… commit`, never `git config`.
- **Plan the pull requests together.** List the files each approved area will change. Two areas that change the same file become one pull request, or the second is based on the first's branch and says so; never two open pull requests that conflict.
- **Choose the checks before changing anything.** From `$OUT/checks.json`, take the commands that cover the paths each area changes. Run `cheap` ones locally, the cheapest first; run a `slow` one only when nothing cheaper covers the change; leave an `expensive` one (an image build, a stack) to the CI workflow that already runs it, and name that workflow in the pull request. Build at most one image per area, and only when no cheaper check shows the requirement. Wait on a long command with its own timeout, never with `sleep`; the one exception is the `review` skill's bounded poll for a draft's checks to register.
- **Check what is already open.** `gh pr list --state open` and the remote's `pq/` branches: when an open pull request already makes an area's change, or touches the same files, open nothing for that area. Name the pull request to the person and record `blocked` with its link. Never close or edit a pull request, and never push to one you did not open in this run.

## For each approved area

1. **Test the unchanged code first.** Read the area's findings again at the current commit and check whether the requirement is already met, for example a runtime upgrade that already offers the hybrid group. If it is, change nothing: write the evidence (the command, its output, the versions) to `$OUT/remediation/<area-id>.md` and record `not_needed`. Propose any extra separately, as a note. Otherwise run the checks you chose on the unchanged code, in a worktree at the base commit, and save each one's output to `$OUT/logs/<area-id>/base/<name>.log`, and run the scanner over it (`node <pq-scan's directory>/scan.mjs <base worktree> --out $OUT/logs/<area-id>/base/candidates.json`): the review brief gives these for the base.
2. **Check the target is reachable.** Confirm from the installed versions and their documentation that the library, runtime or proxy supports the target. If a blocker stands, do only the part that does not depend on it, often making the algorithm configurable, and record the rest as waiting.
3. **Make the change** on `pq/<area-id>` from the default branch, following `pq-targets`: change only what the card says; add before switching, readers before writers; apply it everywhere the setting lives, so a second listener or an older protocol version does not bypass it. Keep the classical algorithm working beside the new one behind one switch, with today's behaviour as the default, and mark the classical path for its removal, as `pq-targets`' Transition window says. Add tests that fail without the change, one for each setting of the switch: classical only, both, post-quantum only, and a disallowed algorithm refused.
4. **Run the checks you chose** from `checks.json` for the paths you changed, saving each one's output to `$OUT/logs/<area-id>/head/<name>.log`, and the tests the change added; then the scanner over your worktree (`node <pq-scan's directory>/scan.mjs <worktree> --out $OUT/verification/<area-id>-candidates.json`), and compare it with the base's: what is left at each place the card's findings cite, and any new classical candidate the change brought in. Skip the scanner for a change to docs or text only. Follow the repository's contribution rules for commit messages and pull request titles; the branch is always `pq/<area-id>`. A failure you did not cause is recorded, never hidden or skipped.
5. **Open the pull request as a draft.** Commit, push the branch, and open it with `gh pr create --draft --head pq/<area-id>`, once: before `gh pr create`, check none is open for the branch already. Its title and body say what changed, the switch and its default, the order to deploy it and flip the switch in, the checks that ran, how to roll back (by configuration, without a revert), what a person must still do, and a "Removing the classical path" section: when it is safe and what the follow-up change deletes. They never contain the findings, the threats, other areas, or file-level descriptions of weaknesses the change does not touch: a pull request describes its change, not the audit. First read the base branch's latest CI (`gh run list --branch <base> --limit 20 --json workflowName,conclusion,headSha`) and name each workflow already failing there under "Pre-existing failures" in the body: the body is written only once, and `gh pr edit` is refused.
6. **Then follow the `review` skill's "From pull request to ready" for this pull request.** It confirms the draft, waits for CI, asks the person once CI is green, reviews or marks it ready, and reports it. What this Recipe adds to it:
   - **The branch names it.** Run `gh pr view`, `gh pr checks` and `gh pr ready` with `pq/<area-id>`, never a number or a URL: the gate checks the area's approval by the branch. When `gh pr view` finds no pull request, or its head is not the commit you pushed, record `blocked` with the reason in `reason`, and stop for that area.
   - **CI.** Add a check shown to be pre-existing to the area's `preexisting_failures` in `decisions.json`. When you record no CI, write the evidence in the area's `ci_evidence`.
   - **The question.** Record the answer at the top of `decisions.json` as `"independent_review": true` (Yes) or `false` (No), when it is asked; it holds for the rest of the run's pull requests. An answer in the person's own words decides it the same way; when it is unclear, or no one answers, take `true`. When no pull request's CI is green, it is never asked: leave it out.
   - **The review.** Ask with `{"action": "review", "prompt": "<the brief>", "wait": true}`, leaving `model` out: the default, GPT-6.2 Astra, is another family from yours. A deployment whose model endpoint does not serve it names one that it does here, as `"model": "<provider>/<model_id>"`. The reviewer runs no commands and has none of this Recipe's skills, so the brief carries everything it weighs:
     - the intent: the card and its findings;
     - the base and head commits, the pull request's link, and the diff (`git diff <base>...<head>`, or `git diff <reviewed>..<head>` for the second review);
     - your worktree's path, so it reads the changed files around the diff;
     - the checks you ran on your change (step 4) and their output, and the logs under `$OUT/logs/<area-id>/base/` for the unchanged repository, so a failure there is not taken for one the change caused;
     - the scanner comparison: what the base's and your worktree's candidates show at each place the card's findings cite, and any new classical candidate;
     - the `pq-targets` rules the change follows, pasted or summarised, since the reviewer has none of this Recipe's skills: the target row for this area, and the facts the change relies on from its product's file in `pq-targets/references/`; hybrid groups and modes from the protocol's standard and the installed library only, never one the change builds itself; the transition window, with the classical algorithm kept working beside the new one behind one switch whose default is today's behaviour (a verifier that learns ML-DSA-65 still accepts RS256); accepting and producing as separate settings, readers before writers; a `PQ-TRANSITION(<area-id>)` marker at each classical path the follow-up change deletes; and a test for each setting of the switch;
     - what to try to show: a place that sets the same thing and was left unchanged; an older protocol version or fallback that bypasses it; a reader, older client or partner the change breaks; a hybrid the change built itself; the classical algorithm removed in the same change, or RS256 no longer accepted; no single switch for the transition, or call sites that bypass it; a default that changes today's behaviour; a setting of the switch (classical only, both, post-quantum only) without a test; a classical path left without its `PQ-TRANSITION` marker; anything the card did not ask for; a disabled check or weakened test;
     - to add `"area": "<area-id>"` to its reply.
   - **Its reply.** Write the first review's reply to `$OUT/verification/<area-id>.json` and the second's to `$OUT/verification/<area-id>.2.json`, unchanged. List minor problems, and why each problem you found does not hold, in `$OUT/verification/<area-id>.md` and your reply. A review that ends without a verdict is interrupted: write no verification file for it, never one you made up; say why in `$OUT/verification/<area-id>.md`. An interrupted review ends the review and its repair for that area: push no more commits and start no other review, record the CI state on the head as it is, and leave the pull request a draft.
7. **Record the area's outcome** in `decisions.json`, from where the flow ended:
   - **No, CI green**: marked ready. `pr_open`, `verifier` `skipped`, `ci` `pass` or `none`.
   - **Yes, a passing review and CI green on the final commit**: marked ready. `pr_open`, `verifier` `pass`, `ci` `pass` or `none`.
   - **Yes, otherwise**: a draft. `pr_draft` with the `ci` state on its final commit and a `reason`: `review_failed` with `verifier` `fail` (a blocking problem still stands after the second review) or `interrupted`, whatever CI shows; otherwise `checks_failed` (`ci` `fail`) or `checks_pending` (`ci` `pending`), with the last review's `verifier`.
   - **CI never green**, after its fixes or at 60 minutes, whatever was answered and before anything was asked: a draft with no review. `pr_draft` with `reason` `checks_failed` and `ci` `fail`, or `checks_pending` and `ci` `pending`, and no `verifier`.

Never merge, enable auto-merge, mark ready a pull request this run did not open, or push to the default branch.

Write each outcome into `$OUT/decisions.json` beside the person's decision:

```json
{
  "independent_review": true,
  "A1": { "decision": "approved", "comment": null, "outcome": "pr_open", "pull_request": "https://github.com/owner/name/pull/12", "verifier": "pass", "ci": "pass", "preexisting_failures": ["docs-links"] },
  "A2": { "decision": "approved", "comment": null, "outcome": "pr_draft", "pull_request": "https://github.com/owner/name/pull/13", "ci": "pending", "reason": "checks_pending" }
}
```

`outcome` is `pr_open` (marked ready), `pr_draft` (left a draft: CI was not green, or the review failed or was interrupted), `not_needed`, `blocked`, `human_task` or `waiting`. `verifier` is `pass` or `fail`, the verdict of the last review (`$OUT/verification/<area-id>.2.json` after a second review, `$OUT/verification/<area-id>.json` otherwise); `interrupted`, when a review ended without a verdict, with no verification file for it and the reason in `$OUT/verification/<area-id>.md`; `skipped`, when the person answered No; or absent, when CI was never green and no review was asked for. `ci` is the state of the pull request's checks on its final commit: `pass`, `fail`, `pending` (still running at the time limit) or `none` (the repository runs no checks on it, with the evidence in `ci_evidence`). A `pr_draft` always has a `reason` and a `ci` state: `checks_failed`, `checks_pending` or `review_failed`; a `blocked` area says why in `reason`, in words. `preexisting_failures` lists the checks shown to fail the same way on the base branch, accepted and not fixed.

## Summary

Set `run_status` in `run.json` to `complete`, or `incomplete` with a `reason`, then:

```sh
node "<this skill's directory>/summary.mjs" "$OUT"
```

It writes `$OUT/summary.json` from the validated files: the counts by band, the person's answer on a review by a different model, and each area's title, band, decision, outcome, pull request, review, the number of reviews and the blocking and minor problems the last one left, CI state, a draft's reason and the pre-existing failures. It refuses a verification file whose problems lack a severity, or whose verdict does not follow from them; a `verifier` `pass` or `fail` without the verification reply it comes from; a second review without a first, or any review after an interrupted one; and any combination of the answer, outcome, verifier, CI state and reason that the flow above does not produce. Another agent reads this file. Never write it by hand.

**Interactive**: end with `show_artifact` on `$OUT/THREATS.md`, and a reply of a few lines: the counts, each pull request with its area's title and whether it is ready or a draft and why, and what is left for the person.

## Done when

Every approved area has one pull request that conflicts with no other (ready with CI green on its final commit, after a passing review or without one when the person answered No, or a draft with what is still open), a no-change result with evidence, a person's steps, or a recorded blocker; `summary.json` is written; and nothing about the audit left `$OUT`.

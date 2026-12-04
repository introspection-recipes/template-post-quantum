---
name: pq-fix
description: "Last step of a post-quantum check: for each area the person approved, test the unchanged code, make the change on its own branch and open its pull request. When the person chose an independent review, it opens as a draft, a pqc-verifier subagent on a different model tries to break it, confirmed problems are fixed, and only then is it marked ready. Then write summary.json."
---

# Post-quantum: fix, open the pull request, review it

One branch and one pull request per approved area of kind `pull_request`. An approved `human_task` area gets its steps written into `$OUT/remediation/<area-id>.md` for the person, and an approved `wait` area its review date; neither changes the repository.

## Before the first change

- **Work in your own worktree.** `git worktree add` a directory under `$OUT/worktrees/`, never the person's own working tree, and make every branch there. Never switch branches, stash or commit in the checkout the person is using. The stash is shared with that checkout, so never stash in a worktree either: to run the unchanged code beside your change, add a second worktree at the base commit with `--detach`. Git's configuration is shared too: name who commits with `git -c user.name=… -c user.email=… commit`, never `git config`.
- **Plan the pull requests together.** List the files each approved area will change. Two areas that change the same file become one pull request, or the second is based on the first's branch and says so; never two open pull requests that conflict.
- **Choose the checks before changing anything.** From `$OUT/checks.json`, take the commands that cover the paths each area changes. Run `cheap` ones locally, the cheapest first; run a `slow` one only when nothing cheaper covers the change; leave an `expensive` one (an image build, a stack) to the CI workflow that already runs it, and name that workflow in the pull request. Build at most one image per area, and only when no cheaper check shows the requirement. Wait on a long command with its own timeout, never with `sleep`.
- **Check what is already open.** `gh pr list --state open` and the remote's `pq/` branches: when an open pull request already makes an area's change, or touches the same files, open nothing for that area. Name the pull request to the person and record `blocked` with its link. Never close or edit a pull request, and never push to one you did not open in this run.

## For each approved area

1. **Test the unchanged code first.** Read the area's findings again at the current commit and check whether the requirement is already met, for example a runtime upgrade that already offers the hybrid group. If it is, change nothing: write the evidence (the command, its output, the versions) to `$OUT/remediation/<area-id>.md` and record `not_needed`. Propose any extra separately, as a note.
2. **Check the target is reachable.** Confirm from the installed versions and their documentation that the library, runtime or proxy supports the target. If a blocker stands, do only the part that does not depend on it, often making the algorithm configurable, and record the rest as waiting.
3. **Make the change** on `pq/<area-id>` from the default branch, following `pq-targets`: change only what the card says; add before switching, readers before writers; apply it everywhere the setting lives, so a second listener or an older protocol version does not bypass it. Keep the classical algorithm working beside the new one behind one switch, with today's behaviour as the default, and mark the classical path for its removal, as `pq-targets`' Transition window says. Add tests that fail without the change, one for each setting of the switch: classical only, both, post-quantum only, and a disallowed algorithm refused.
4. **Run the checks you chose** from `checks.json` for the paths you changed, and follow its contribution rules for commit messages and pull request titles; the branch is always `pq/<area-id>`. A failure you did not cause is recorded, never hidden or skipped.
5. **Open the pull request.** Commit, push the branch, and open it with `gh pr create --head pq/<area-id>`: as a draft (`--draft`) when `independent_review` in `decisions.json` is `true`, ready for review when it is `false`; when it is missing, as when the question was never answered, take `true`. Open each pull request once: before `gh pr create`, check none is open for the branch already. Its title and body say what changed, the switch and its default, the order to deploy it and flip the switch in, the checks that ran, how to roll back (by configuration, without a revert), what a person must still do, and a "Removing the classical path" section: when it is safe and what the follow-up change deletes. They never contain the findings, the threats, other areas, or file-level descriptions of weaknesses the change does not touch: a pull request describes its change, not the audit.
6. **No independent review** (`independent_review` is `false`). The person chose to have it opened ready, often because their own review tools pick a pull request up once it is ready. Start no verifier. Record `pr_open` with the link and `verifier` `skipped`.
7. **Independent review** (`independent_review` is `true`). Start a `pqc-verifier` subagent on the draft with the card, its findings, the branch, the pull request's link and base branch, its head commit, and a worktree path for it under `$OUT/worktrees/`. Make every `gh` call yourself: the verifier reads the draft with git, never `gh`. It runs on a different model family from yours, so its review does not share the author's blind spots. It did not write the change, and tries to show the requirement is not met. It changes nothing, and replies with its verdict as JSON (`area`, `commit`, `verdict` `pass` or `fail`, `checks`, and `problems`, each with path:line and a suggested fix). Write that reply to `$OUT/verification/<area-id>.json` yourself, unchanged.
8. **On `fail`**, check each problem it lists against the code yourself. Fix only the ones you confirm, with new commits on the same branch, never a forced push or a rewrite of what is pushed; push; and start a new `pqc-verifier` on the new head commit, since a verifier that has replied gives the same verdict again. For each problem you find does not hold, note why in `$OUT/verification/<area-id>.md`. At most two rounds of fixes.
9. **On `pass`**, mark the pull request ready with `gh pr ready pq/<area-id>`, and record `pr_open` with the link and `verifier` `pass`.
10. **Still `fail` after two rounds**: leave the pull request a draft, and record `pr_draft` with the link and `verifier` `fail`; the problems still standing are in its verification file. Tell the person what is left open.
11. **Without the subagent tool**, review the draft yourself as the verifier's instructions say, and fix what you confirm. Leave it a draft, because nobody independent reviewed it, and record `pr_draft` with the link and `verifier` `self_review`.

Never merge, enable auto-merge, mark ready a pull request this run did not open, or push to the default branch.

Write each outcome into `$OUT/decisions.json` beside the person's decision:

```json
{
  "independent_review": true,
  "A1": { "decision": "approved", "comment": null, "outcome": "pr_open", "pull_request": "https://github.com/owner/name/pull/12", "verifier": "pass" },
  "A2": { "decision": "approved", "comment": null, "outcome": "pr_draft", "pull_request": "https://github.com/owner/name/pull/13", "verifier": "fail" }
}
```

`outcome` is `pr_open` (ready for review), `pr_draft` (left a draft: the review still failed, or no independent reviewer ran), `not_needed`, `blocked`, `human_task` or `waiting`. `verifier` is `pass`, `fail`, `self_review` or `skipped` (the person chose to open pull requests ready).

## Summary

Set `run_status` in `run.json` to `complete`, or `incomplete` with a `reason`, then:

```sh
node "<this skill's directory>/summary.mjs" "$OUT"
```

It writes `$OUT/summary.json` from the validated files: the counts by band, the person's choice of an independent review, and each area's title, band, decision, outcome, pull request and review. Another agent reads this file. Never write it by hand.

**Interactive**: end with `show_artifact` on `$OUT/THREATS.md`, and a reply of a few lines: the counts, each pull request with its area's title and whether it is ready or a draft, and what is left for the person.

## Done when

Every approved area has one pull request that conflicts with no other (ready after a passing review, ready without one when the person chose that, or a draft with the problems still open), a no-change result with evidence, a person's steps, or a recorded blocker; `summary.json` is written; and nothing about the audit left `$OUT`.

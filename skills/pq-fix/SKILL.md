---
name: pq-fix
description: "Last step of a post-quantum check: for each area the person approved, test the unchanged code, make the change on its own branch, have a pqc-verifier subagent try to break it, and open a pull request only when the verifier passes. Then write summary.json."
---

# Post-quantum: fix, verify, open the pull request

One branch and one pull request per approved area of kind `pull_request`. An approved `human_task` area gets its steps written into `$OUT/remediation/<area-id>.md` for the person, and an approved `wait` area its review date; neither changes the repository.

## Before the first change

- **Work in your own worktree.** `git worktree add` a directory under `$OUT/worktrees/`, never the person's own working tree, and make every branch there. Never switch branches, stash or commit in the checkout the person is using. The stash is shared with that checkout, so never stash in a worktree either: to run the unchanged code beside your change, add a second worktree at the base commit with `--detach`. Git's configuration is shared too, so never write `git config`. Commit as the person: the checkout's own `user.name` and `user.email` (`git config --get`), never an identity you make up, since hosts such as Vercel refuse to build a commit whose author is not on the team. Only when none is set, ask for theirs and pass it with `git -c user.name=… -c user.email=… commit`.
- **Plan the pull requests together.** List the files each approved area will change. Two areas that change the same file become one pull request, or the second is based on the first's branch and says so; never two open pull requests that conflict.
- **Choose the checks before changing anything.** From `$OUT/checks.json`, take the commands that cover the paths each area changes. Run `cheap` ones locally, the cheapest first; run a `slow` one only when nothing cheaper covers the change; leave an `expensive` one (an image build, a stack) to the CI workflow that already runs it, and name that workflow in the pull request. Build at most one image per area, and only when no cheaper check shows the requirement. Wait on a long command with its own timeout, never with `sleep`.
- **Check what is already open.** `gh pr list --state open` and the remote's `pq/` branches: when an open pull request already makes an area's change, or touches the same files, open nothing for that area. Name the pull request to the person and record `blocked` with its link. Never close or edit a pull request, and never push to one you did not open in this run.

## For each approved area

1. **Test the unchanged code first.** Read the area's findings again at the current commit and check whether the requirement is already met, for example a runtime upgrade that already offers the hybrid group. If it is, change nothing: write the evidence (the command, its output, the versions) to `$OUT/remediation/<area-id>.md` and record `not_needed`. Propose any extra separately, as a note.
2. **Check the target is reachable.** Confirm from the installed versions and their documentation that the library, runtime or proxy supports the target. If a blocker stands, do only the part that does not depend on it, often making the algorithm configurable, and record the rest as waiting.
3. **Make the change** on `pq/<area-id>` from the default branch, following `pq-targets`: change only what the card says; add before switching, readers before writers; apply it everywhere the setting lives, so a second listener or an older protocol version does not bypass it. Keep the classical algorithm working beside the new one behind one switch, with today's behaviour as the default, and mark the classical path for its removal, as `pq-targets`' Transition window says. Add tests that fail without the change, one for each setting of the switch: classical only, both, post-quantum only, and a disallowed algorithm refused.
4. **Run the checks you chose** from `checks.json` for the paths you changed, and follow its contribution rules for commit messages and pull request titles; the branch is always `pq/<area-id>`. A failure you did not cause is recorded, never hidden or skipped.
5. **Verify independently.** Start a `pqc-verifier` subagent with the card, its findings, the branch, the commit, and a worktree path for it under `$OUT/worktrees/`. It did not write the change, and tries to show the requirement is not met. It writes `$OUT/verification/<area-id>.json` with `verdict` `pass` or `fail`. Without the subagent tool, check it yourself as the verifier's instructions say, and record `self_review`.
6. **On `fail`**, fix what it found and verify again, at most twice; then record `verifier_failed` with its evidence and open nothing.
7. **On `pass`**, commit, push the branch, and open the pull request ready for review with `gh pr create`. Its title and body say what changed, the switch and its default, the order to deploy it and flip the switch in, the checks that ran, how to roll back (by configuration, without a revert), what a person must still do, and a "Removing the classical path" section: when it is safe and what the follow-up change deletes. They never contain the findings, the threats, other areas, or file-level descriptions of weaknesses the change does not touch: a pull request describes its change, not the audit.
8. Record `pr_open` with the link. Never merge, enable auto-merge, or push to the default branch. Open each pull request once: before `gh pr create`, check none is open for the branch already.

Write each outcome into `$OUT/decisions.json` beside the person's decision:

```json
{ "A1": { "decision": "approved", "comment": null, "outcome": "pr_open", "pull_request": "https://github.com/owner/name/pull/12", "verifier": "pass" } }
```

`outcome` is `pr_open`, `not_needed`, `verifier_failed`, `blocked`, `human_task` or `waiting`.

## Summary

Set `run_status` in `run.json` to `complete`, or `incomplete` with a `reason`, then:

```sh
node "<this skill's directory>/summary.mjs" "$OUT"
```

It writes `$OUT/summary.json` from the validated files: the counts by band, and each area's title, band, decision, outcome and pull request. Another agent reads this file. Never write it by hand.

**Interactive**: end with `show_artifact` on `$OUT/THREATS.md`, and a reply of a few lines: the counts, each pull request with its area's title, what is left for the person, and, from `summary.json`'s `held`, how many findings wait for a next round and that running the check again in this repository offers them.

## Done when

Every approved area has one verified pull request that conflicts with no other, a no-change result with evidence, a person's steps, or a recorded blocker; `summary.json` is written; and nothing about the audit left `$OUT`.

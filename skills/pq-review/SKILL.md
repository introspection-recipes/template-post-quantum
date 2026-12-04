---
name: pq-review
description: "Third step of a post-quantum check: group the findings into at most eight areas to improve a round, P0 and P1 first, each one change a person can approve, write a review card for each, and ask the person with review_artifacts which to turn into pull requests."
---

# Post-quantum: choose what to fix

The person decides which areas become pull requests. They approve an outcome, never a mechanism: each card says what will hold afterwards, what keeps working, and what they would still do themselves.

## 1. Group the findings into areas

**First, what is already in flight.** List the open pull requests and the files each one changes (`gh pr list --state open --json number,title,headRefName,files`). A finding whose places an open pull request already changes is not a new area: the card for its area says "Already proposed in #N", its `kind` is `human_task`, and `you_do` is reviewing that pull request. Never offer a change that would conflict with an open pull request.

An area is one change: one pull request, one task for a person, or one thing to wait for. Group only findings one change fixes, such as every listener reading one TLS setting, or a token's issuer and its verifiers. A round offers at most **eight** areas, ordered by their highest band. The cards name bands as priorities: `high` is P0, `medium` P1, `low` P2.

- **The first round offers P0 and P1 only.** Start from the top of the ranking and stop at eight; never fill a slot with a P2, so a round with five P0 and P1 areas has five cards. What is left stays in `THREATS.md` and is held for a later round, not dropped.
- **A later round** (`round` in `run.json` above 1) offers the next eight from the held findings, P1 before P2, and never a finding an earlier round offered (`rounds/<n>/areas.json`) or one marked `resolved`. Area ids continue from the last round's (`A9` after `A8`), so a branch or approval from an earlier round is never reused.
- A `high` finding always has an area, even when its fix is a person's task or a wait.
- Leave out `info` findings: they are already hybrid or post-quantum.
- Prefer an area a pull request can deliver over one that waits, inside a band. Internal systems are where post-quantum authentication ships today (`pq-targets`, Internal systems first): an `internal` area that moves tokens to ML-DSA-65, certificates to an ML-DSA private CA, or key exchange to `X25519MLKEM768` comes before a `partner` or `public` area of the same band.
- One transition step per area: moving a `SecurityPolicy` to `extAuth` with the same keys is one area, publishing the ML-DSA key and switching issuers are later ones. Say on the card which step it is and what comes next.

Write `$OUT/areas.json`:

```json
[
  {
    "id": "A1",
    "title": "Public API traffic can't be recorded now and decrypted later",
    "findings": ["F-002", "F-005"],
    "kind": "pull_request",
    "threat": "Anyone recording traffic to the public API today can decrypt it once ECDH falls, and the API carries customer records kept for years.",
    "change": "The edge proxy offers the hybrid group X25519MLKEM768 first, keeping X25519 and P-256 after it.",
    "keeps": "Every client that does not offer the hybrid group connects as it does today, on the classical groups.",
    "you_do": ["Deploy the proxy change.", "Watch for clients or middleboxes that fail on the larger handshake."],
    "verify": "A local proxy negotiates X25519MLKEM768 with a client that offers it and X25519 with one that does not; the repository's own checks pass."
  }
]
```

`title` is the outcome in the person's words, not the mechanism. For a `pull_request` area, `keeps` names the switch that keeps the classical algorithm working beside the new one, its default, and what the later change that removes the classical algorithm waits for (`pq-targets`, Transition window). `kind` is `pull_request`, `human_task` or `wait`. `you_do` is empty when nothing is left to a person beyond reviewing. `verify` says what will be checked after approval; nothing in it is run now.

## 2. Write the cards

```sh
node "<this skill's directory>/cards.mjs" "$OUT"
```

It checks `areas.json` against `findings.json` (at most eight areas, each finding in at most one, ordered by band, no `info` finding, no P2 in the first round, nothing an earlier round offered) and writes one card per area to `$OUT/cards/`, with `cards/index.json` listing each card's path and label. Fix every error it reports and run it again.

## 3. Ask the person

**Interactive.** Call `review_artifacts` with `title` "Post-quantum: what should I fix?" and `items` from `cards/index.json`, in that order. Before it, in your reply: how many findings, as P0, P1 and P2; how many are on these cards and how many are held for a later round, from `node "<this skill's directory>/cards.mjs" "$OUT" --held`; and that approving a card asks for a pull request, or for the steps for a person, and that nothing is merged.

Record each decision in `$OUT/decisions.json`, keyed by area id:

```json
{ "A1": { "decision": "approved", "comment": null }, "A2": { "decision": "changes_requested", "comment": "keep RSA for the partner API until June" } }
```

- **Approved**: the area goes to `pq-fix`. A comment with an approval is the person's instruction for how to build it; follow it.
- **Changes requested**: revise the area as the comment says, write the cards again, and review only the revised cards once more. A second request for changes on the same area leaves it out, recorded as `changes_requested`.
- **Not reviewed**, or the review cancelled: no change for that area.

**Report only.** When the person asked for the report and no changes, skip the review: record every area `pending`, end with `show_artifact` on `$OUT/THREATS.md`, and say the cards are there for whenever they want fixes.

**Delegated.** `review_artifacts` declines in a delegated run. Write `decisions.json` with every area `pending`, run `pq-fix`'s summary step, and end: the agent that started the task shows the same cards to its person and starts a fix task with the areas they approved, in the task metadata as `"pq": {"approved": ["A1", "A3"]}`. A run started that way treats those areas as approved and asks nothing.

## Done when

`areas.json` and the cards pass `cards.mjs`, and `decisions.json` holds a decision for every area. Next is `pq-fix` for the approved areas; with none approved, its summary step only.

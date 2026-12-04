// Decides which tool calls run. It holds three things the instructions also
// say, so they do not rest on the instructions alone:
//
//   1. Only the lead commits, pushes or writes to the Git host.
//   2. Nothing is pushed or opened for an area the person has not approved.
//      A report-only run has no approvals, so it publishes nothing.
//   3. A checkout is changed only in a worktree under the output folder's
//      `worktrees/` directory, never where the person is working.
//
// It reads commands by name. A command hidden in a script, `eval` or a
// variable is not seen: the boundary that cannot be talked around is the
// access the session holds (the runtime's grant, or the person's own login).
//
// Pure: no Pi imports, so it is tested directly.

const WORKTREES = "/worktrees/";
const VERIFICATION = "/verification/";

const TREE_CHANGING = new Set([
  "add", "am", "apply", "checkout", "cherry-pick", "clean", "commit", "merge", "mv", "pull",
  "rebase", "reset", "restore", "revert", "rm", "stash", "switch",
]);
const GH_READS = {
  pr: new Set(["list", "view", "diff", "checks", "status"]),
  issue: new Set(["list", "view", "status"]),
  repo: new Set(["view"]),
  run: new Set(["list", "view"]),
  auth: new Set(["status"]),
  search: null, // every action reads
};
const GH_API_WRITE = /(^|\s)(-X|--method|-f|-F|--field|--raw-field|--input)(\s|=|$)/;

// cards.mjs names a card `NN-<area id>-<slug>.md`, and pq-fix's branch for
// that area is `pq/<area id>`.
export function areaOfCard(file) {
  const m = /(?:^|\/)\d+-([a-z]\d+)-[^/]*\.md$/i.exec(String(file ?? ""));
  return m ? m[1].toLowerCase() : null;
}

function areasOfBranches(text) {
  return [...String(text).matchAll(/\bpq\/([a-z]\d+)(?![a-z0-9])/gi)].map((m) => m[1].toLowerCase());
}

function unquote(word) {
  return word.replace(/^["']|["']$/g, "");
}

// The directory a command at `index` runs in: the last `cd` before it.
function directoryAt(command, index, cwd) {
  let dir = cwd;
  for (const m of command.matchAll(/(?:^|[;&|\n(]\s*)cd\s+("[^"]*"|'[^']*'|[^\s;&|]+)/g)) {
    if (m.index < index) dir = unquote(m[1]);
  }
  return dir ?? "";
}

export function createGate({ lead, trustTaskApprovals = false } = {}) {
  const approved = new Set();

  function unapproved(areas) {
    if (trustTaskApprovals) return null;
    return areas.find((a) => !approved.has(a)) ?? null;
  }

  function checkPush(rest) {
    if (!lead) return "Only the lead pushes. Put what you would change in your report.";
    if (/(^|\s)(--force|-f)(\s|$)/.test(rest)) return "A forced push is refused. Use --force-with-lease on your own pq/ branch.";
    if (/(^|[\s:])(main|master)(\s|$)/.test(rest)) return "A push to the default branch is refused. Push a pq/<area> branch.";
    const areas = areasOfBranches(rest);
    if (areas.length === 0) return "Name the branch you push, as pq/<area id>, so its approval can be checked.";
    const missing = unapproved(areas);
    if (missing) return `Area ${missing.toUpperCase()} has no recorded approval from the review, so nothing is pushed for it.`;
    return null;
  }

  function checkGit(verb, rest, dir) {
    if (verb === "push") return checkPush(rest);
    const changes = TREE_CHANGING.has(verb) || (verb === "branch" && /(^|\s)-[dDmM]\b/.test(rest));
    if (!changes) return null;
    if (!lead && verb === "commit") return "Only the lead commits. Put what you would change in your report.";
    if (!dir.includes(WORKTREES)) {
      return `git ${verb} changes a checkout. Do it in a worktree under the output folder's worktrees/ directory, never in the person's checkout.`;
    }
    return null;
  }

  function checkGh(group, action, rest) {
    if (!lead) return "Only the lead uses gh. Put what you found in your report.";
    if (group === "api") {
      return GH_API_WRITE.test(` ${action ?? ""} ${rest}`) ? "A write through gh api is refused. Use gh pr for a pull request." : null;
    }
    const reads = GH_READS[group];
    if (reads === null || reads?.has(action)) return null;
    if (group === "pr" && action === "merge") return "Merging is the person's. Nothing is merged.";
    if (group !== "pr" && group !== "issue") return `gh ${group} ${action ?? ""} is refused: this Recipe writes pull requests and nothing else.`.replace("  ", " ");
    if (!trustTaskApprovals && approved.size === 0) return "No area has a recorded approval from the review, so nothing is written to the Git host.";
    const missing = unapproved(areasOfBranches(rest));
    if (missing) return `Area ${missing.toUpperCase()} has no recorded approval from the review.`;
    return null;
  }

  function checkBash(command, cwd) {
    for (const m of command.matchAll(/\bgit\s+((?:-C\s+(?:"[^"]*"|'[^']*'|\S+)\s+|-c\s+\S+\s+|--[\w-]+(?:=\S+)?\s+)*)([a-z][\w-]*)([^;&|\n]*)/g)) {
      const dashC = /-C\s+("[^"]*"|'[^']*'|\S+)/.exec(m[1]);
      const dir = dashC ? unquote(dashC[1]) : directoryAt(command, m.index, cwd);
      const reason = checkGit(m[2], m[3], dir);
      if (reason) return reason;
    }
    for (const m of command.matchAll(/(?:^|[;&|\n(]\s*)gh\s+([a-z][\w-]*)(?:\s+([a-z][\w-]*))?([^;&|\n]*)/g)) {
      const reason = checkGh(m[1], m[2], m[3]);
      if (reason) return reason;
    }
    return null;
  }

  return {
    approved,

    // `details.reviews` of a review_artifacts result: { path, decision }.
    recordReview(details) {
      for (const review of details?.reviews ?? []) {
        const area = areaOfCard(review.path);
        if (!area) continue;
        if (review.decision === "approved") approved.add(area);
        else approved.delete(area);
      }
    },

    // Returns why a call is refused, or null to let it run.
    check(toolName, input, cwd = "") {
      if (toolName === "bash") return checkBash(String(input?.command ?? ""), cwd);
      if (!lead && (toolName === "write" || toolName === "edit")) {
        const file = String(input?.path ?? input?.file_path ?? "");
        if (!file.includes(VERIFICATION)) return "A subagent writes only its own file under the output folder's verification/ directory.";
      }
      return null;
    },
  };
}

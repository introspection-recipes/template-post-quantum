// Refuses the operations the person keeps for themselves, and names the tool
// that does each one instead, so the agent never has to phrase a command to
// pass. Two things are the person's:
//
//   1. Publishing. Nothing reaches the Git host from bash: publish_area pushes
//      and opens or updates the draft, and mark_ready marks it ready, each for
//      an area the person approved.
//   2. Their checkout. It is changed only in an area's worktree under the
//      output folder, which prepare_area makes: the lead's write and edit, and
//      a git command that changes a checkout, are refused anywhere else in it,
//      and so is what a worktree shares with it (the stash, the configuration,
//      the remotes, branches and tags).
//
// It reads commands as text. One hidden in a script written earlier is not
// seen: the boundary that cannot be talked around is the access the session
// holds (the runtime's grant, or the person's own login).
//
// Pure: no Pi imports, so it is tested directly.

const PUBLISH = "publish_area pushes the area's branch and opens or updates its draft; mark_ready marks it ready.";

const PUSH = /(?<![\w.-])git\b[^\n;&|]*\bpush\b/;
const GH = /(?<![\w.-])gh\s+([\w-]+)(?:\s+([\w-]+))?([^\n;&|]*)/g;
const GH_READS = {
  pr: new Set(["list", "view", "diff", "checks", "status"]),
  issue: new Set(["list", "view", "status"]),
  repo: new Set(["view"]),
  run: new Set(["list", "view", "watch"]),
  auth: new Set(["status"]),
  search: null, // every action reads
};
const GH_API_WRITE = /\s(-X|--method|-f|-F|--field|--raw-field|--input)\b/;

const CHANGES_TREE = new Set([
  "add", "am", "apply", "checkout", "cherry-pick", "clean", "commit", "merge", "mv", "pull",
  "rebase", "reset", "restore", "revert", "rm", "switch",
]);
const GIT_COMMAND = /(?<![\w.-])git((?:\s+(?:-C\s+\S+|-c\s+\S+|--no-pager|-P))*)\s+([\w-]+)([^\n;&|]*)/g;
const CD = /(?<![\w.-])cd\s+("[^"]*"|'[^']*'|[^\s;&|)]+)/g;

const unquote = (word) => word.replace(/^["']|["']$/g, "");

// A path with `.`, `..` and `~` resolved against `dir`.
export function resolvePath(file, dir) {
  let raw = unquote(String(file ?? "")).replace(/^@/, "");
  const home = process.env.HOME ?? "";
  if (raw === "~" || raw.startsWith("~/")) raw = `${home}${raw.slice(1)}`;
  const joined = raw.startsWith("/") ? raw : `${String(dir ?? "").replace(/\/+$/, "")}/${raw}`;
  const out = [];
  for (const part of joined.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
}

const inside = (dir, file) => file === dir || file.startsWith(`${dir.replace(/\/+$/, "")}/`);

// cards.mjs names a card `NN-<area id>-<slug>.md`.
export function areaOfCard(file) {
  const m = /(?:^|\/)\d+-([a-z]\d+)-[^/]*\.md$/i.exec(String(file ?? ""));
  return m ? m[1].toLowerCase() : null;
}

// The review's answer as the model reads it, one line per card:
// `<path>: approved`, `<path>: changes requested — "…"`, `<path>: not reviewed`.
const DECISIONS = { approved: "approved", "changes requested": "changes_requested", "not reviewed": "not_reviewed" };
export function reviewsFromText(text) {
  const reviews = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = /^(.+?): (approved|changes requested|not reviewed)(?: \(not opened\))?(?: — ".*")?$/.exec(line.trim());
    if (m) reviews.push({ path: m[1], decision: DECISIONS[m[2]] });
  }
  return reviews;
}

// `place()` names the person's checkout and the output folder once run.json
// records them, and null before.
export function createGate({ lead, place = () => null } = {}) {
  const approved = new Set();
  // The person's last answer for each area's card.
  const decisions = new Map();

  function record(review) {
    const area = areaOfCard(review.path);
    if (!area) return;
    if (review.decision === "approved") approved.add(area);
    else if (review.decision === "changes_requested") approved.delete(area);
    if (review.decision !== "not_reviewed" || !decisions.has(area)) decisions.set(area, review.decision);
  }

  // Whether `dir` is the person's checkout and not the output folder in it.
  function theirs(dir) {
    const where = place();
    if (!where?.checkout) return false;
    const checkout = resolvePath(where.checkout, "/");
    const out = where.out ? resolvePath(where.out, "/") : null;
    return inside(checkout, dir) && !(out && inside(out, dir)) && !dir.endsWith("/.git/info/exclude");
  }

  // Quoted text is not a command (a search pattern, a commit message), unless
  // the command hands text to a shell.
  const RUNS_TEXT = /(?<![\w.-])(?:(?:ba|z|da|k)?sh|eval|source)(?![\w.-])/;
  const unquoted = (command) => (RUNS_TEXT.test(command) ? command : command.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, "''"));

  function checkBash(raw, cwd) {
    const command = unquoted(raw);
    if (!lead && /(?<![\w.-])(git|gh)\s/.test(command)) {
      return "A subagent reads and reports: git and gh are the lead's. Put what you found in your reply.";
    }
    if (PUSH.test(command)) return `git push is not run from bash. ${PUBLISH}`;
    for (const m of command.matchAll(GH)) {
      const [, group, action = "", rest] = m;
      if (group === "api" ? !GH_API_WRITE.test(` ${action}${rest}`) : GH_READS[group] === null || GH_READS[group]?.has(action)) continue;
      if (group === "pr" && action === "merge") return "Merging is the person's. Nothing is merged.";
      return `gh ${group} ${action} writes to the Git host, which is not done from bash. ${PUBLISH}`;
    }
    for (const m of command.matchAll(GIT_COMMAND)) {
      const [, options, verb, rest] = m;
      if (verb === "stash" && !/^\s*(list|show)\b/.test(rest)) return "The stash is shared with the person's checkout. To see the unchanged code, use the base worktree prepare_area made.";
      if (verb === "config" && !/--get|--list|-l\b|\bget\b|\blist\b/.test(rest) && /\S+\s+\S+|--unset|--add|--replace-all|\bset\b|\bunset\b/.test(rest.trim())) {
        return "The configuration is shared with the person's checkout. publish_area commits with who commits already set.";
      }
      if (verb === "remote" && /^\s*(add|set-url|remove|rm|rename|set-head|set-branches)\b/.test(rest)) return "The remotes are the person's.";
      if ((verb === "branch" && /\s(-[dDmMcCf]|--delete|--move|--copy|--force)\b/.test(rest)) || verb === "update-ref" || (verb === "tag" && /\s(-[df]|--delete|--force)\b/.test(rest))) {
        return "Branches and tags are shared with the person's checkout. prepare_area makes the area's own branch.";
      }
      if (!CHANGES_TREE.has(verb)) continue;
      // Where the command runs: its last `cd` before it, then `-C`.
      let dir = cwd;
      for (const c of command.slice(0, m.index).matchAll(CD)) dir = resolvePath(c[1], dir);
      const at = /-C\s+(\S+)/.exec(options);
      if (at) dir = resolvePath(at[1], dir);
      if (theirs(dir)) return `git ${verb} would change the person's checkout. Work in the area's worktree under the output folder, which prepare_area makes.`;
    }
    return null;
  }

  return {
    approved,
    decisions,

    // `details.reviews` of a review_artifacts result: { path, decision }. An
    // approval stands until a later review asks for changes to the same card.
    recordReview(details) {
      for (const review of details?.reviews ?? []) record(review);
    },

    // Rebuilds the answers from every review answer in the session, oldest
    // first. The session's own record is the source on every host: a host
    // that pauses the task rewrites the tool's result when it resumes, with no
    // second tool_result event.
    replaceReviews(texts) {
      approved.clear();
      decisions.clear();
      for (const text of texts) for (const review of reviewsFromText(text)) record(review);
    },

    // Why a call is refused, or null to let it run.
    check(toolName, input, cwd = "") {
      if (toolName === "bash") return checkBash(String(input?.command ?? ""), cwd);
      if (toolName === "write" || toolName === "edit") {
        if (!lead) return "A subagent changes no file. Put what you found, with path:line and the fix you suggest, in your reply to the lead.";
        if (theirs(resolvePath(input?.path, cwd))) {
          return `${input?.path} is in the person's checkout, which stays as it is. Change files in the area's worktree under the output folder, which prepare_area makes.`;
        }
      }
      return null;
    },
  };
}

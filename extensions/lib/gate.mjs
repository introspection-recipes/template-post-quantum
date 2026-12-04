// Decides which tool calls run. It holds three things the instructions also
// say, so they do not rest on the instructions alone:
//
//   1. Only the lead commits, pushes or writes to the Git host, and what it
//      writes there is a pull request it opens: nothing else.
//   2. Nothing is pushed or opened for an area the person has not approved.
//      A report-only run has no approvals, so it publishes nothing.
//   3. A checkout is changed only in a worktree under the output folder's
//      `worktrees/` directory, never where the person is working.
//
// It reads commands by name, where a command starts. One hidden in a script,
// `eval`, a quoted `sh -c`, an alias or a variable is not seen: the boundary
// that cannot be talked around is the access the session holds (the runtime's
// grant, or the person's own login).
//
// Pure: no Pi imports, so it is tested directly.

// Where pq-connect puts the output folder: `outputs/pq/` on the platform and
// beside a local checkout, `~/.introspection/post-quantum/<name>/<time>/` for a
// local run started inside one, or `$OUT` as the skills write it.
const OUT_DIR = String.raw`(?:(?:^|/)outputs/pq|post-quantum/[^/]+/[^/]+|\$\{?OUT\}?)`;
const WORKTREE = new RegExp(`${OUT_DIR}/worktrees/`);
const VERIFICATION = new RegExp(`${OUT_DIR}/verification/`);

const TREE_CHANGING = new Set([
  "add", "am", "apply", "checkout", "cherry-pick", "clean", "commit", "merge", "mv", "pull",
  "rebase", "reset", "restore", "revert", "rm", "switch",
]);
const GIT_OPTIONS = new Set(["--no-pager", "-P", "--no-optional-locks"]);
const PUSH_OPTIONS = /^(-u|--set-upstream|-q|--quiet|-v|--verbose|--porcelain|--progress|--no-progress|--force-with-lease(=.*)?)$/;
const GH_READS = {
  pr: new Set(["list", "view", "diff", "checks", "status"]),
  issue: new Set(["list", "view", "status"]),
  repo: new Set(["view"]),
  run: new Set(["list", "view"]),
  auth: new Set(["status"]),
  search: null, // every action reads
};
// A method, a field or an input makes `gh api` a write, attached forms
// (-XPOST) included.
const GH_API_WRITE = /^(-X|-f|-F|--method|--field|--raw-field|--input)/;
// Git reads its directories from these too, so they are refused like the options.
const GIT_ENV = /\bGIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|NAMESPACE)=/;

// A command starts a line or follows `;`, `&`, `|`, `(`, `{`, `!`, a
// backtick, `then`, `do` or `else`, after any variable assignments and
// wrappers such as `timeout 60` or `xargs`.
const START = String.raw`(?:^|[;&|\n({!\x60]|\bthen\b|\bdo\b|\belse\b)\s*(?:(?:[A-Za-z_]\w*=\S*|sudo|command|exec|time|nice|nohup|env|timeout\s+\S+|xargs(?:\s+[^\s;&|]+)*?)\s+)*`;
// A string handed to a shell to run: `sh -c '…'`, `bash -lc "…"`, `eval "…"`.
const SHELL_STRING = /(?:\b(?:ba|z|da)?sh(?:\s+-\w+)*\s+-\w*c|\beval)\s+$/;
const WORD = String.raw`"[^"]*"|'[^']*'|[^\s;&|)]+`;
const TAIL = String.raw`((?:"[^"]*"|'[^']*'|[^;&|\n)])*)`;
const GIT = new RegExp(`${START}git(?=\\s)${TAIL}`, "g");
const GH = new RegExp(`${START}gh(?=\\s)${TAIL}`, "g");
const CD = new RegExp(`(?:^|[;&|\\n(])\\s*(?:cd|pushd)\\s+(${WORD})`, "g");
const ASSIGN = /(?:^|[;&|\n(]\s*)([A-Za-z_]\w*)=("[^"]*"|'[^']*'|[^\s;&|]*)/g;
// Stands in for a space or a separator inside quoted text.
const FILL = "\u0001";
const ONLY_LEAD_BRANCHES = "Only the lead makes or changes branches. Check a commit out detached, and put what you would change in your report.";

// cards.mjs names a card `NN-<area id>-<slug>.md`, and pq-fix's branch for
// that area is `pq/<area id>`.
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

// The area ids in the task metadata's `pq.approved`, or none. The platform
// gives a task's metadata to its sandbox as INTROSPECTION_TASK_METADATA_JSON.
export function taskApproved(env) {
  try {
    const approved = JSON.parse(env?.INTROSPECTION_TASK_METADATA_JSON || "{}")?.pq?.approved;
    return Array.isArray(approved) ? approved.filter((area) => typeof area === "string") : [];
  } catch {
    return [];
  }
}

function areaOfBranch(name) {
  const m = /^pq\/([a-z]\d+)[\w.-]*$/i.exec(name);
  return m ? m[1].toLowerCase() : null;
}

function unquote(word) {
  return word.replace(/^["']|["']$/g, "").replaceAll(FILL, " ");
}

// A heredoc's body is text, not commands, unless the shell expands it.
function withoutHeredocs(command) {
  return command.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2(?=\n|$)/g, (whole, quote, word, rest, body) =>
    !quote && /\$\(|`/.test(body) ? whole : `<<${word}${rest}`,
  );
}

// Quoted text is one word, not commands: a commit message or a search pattern
// that mentions git starts nothing. A string the shell expands a command in is
// left as it is, and one handed to a shell to run is opened, so those commands
// are read.
function withQuotedAsWords(command) {
  return command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, (quoted, at) => {
    if (SHELL_STRING.test(command.slice(0, at))) return `(${quoted.slice(1, -1)})`;
    if (quoted[0] === '"' && /\$\(|`/.test(quoted)) return quoted;
    return quoted.replace(/[\s;&|(){!`]/g, FILL);
  });
}

// Variables the command sets itself, such as `W=/out/worktrees; git -C $W/a1 …`.
function assignments(command) {
  const vars = {};
  for (const m of command.matchAll(ASSIGN)) vars[m[1]] = unquote(m[2]);
  return vars;
}

function expand(word, vars) {
  return word.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (whole, name) => (name in vars ? vars[name] : whole));
}

function join(dir, target) {
  return /^[/~$]/.test(target) ? target : `${String(dir ?? "").replace(/\/+$/, "")}/${target}`;
}

// The directory a command at `index` runs in: each `cd` or `pushd` before it,
// a relative one taken from the directory before.
function directoryAt(command, index, cwd, vars) {
  let dir = cwd ?? "";
  for (const m of command.matchAll(CD)) {
    if (m.index >= index) break;
    dir = join(dir, expand(unquote(m[1]), vars));
  }
  return dir;
}

// A path with its `.` and `..` resolved, or null when it climbs above where
// it starts.
function normalize(path) {
  const out = [];
  for (const [i, part] of path.split("/").entries()) {
    if (part === "." || (part === "" && i > 0)) continue;
    if (part !== "..") out.push(part);
    else if (out.length > 1) out.pop();
    else return null;
  }
  return out.join("/");
}

function under(pattern, path) {
  const resolved = normalize(path);
  return resolved !== null && pattern.test(resolved);
}

// The words of a command's tail, up to the first redirection.
function words(tail) {
  const out = [];
  for (const m of tail.matchAll(/"[^"]*"|'[^']*'|\S+/g)) {
    if (/^\d*[<>]/.test(m[0])) break;
    out.push(unquote(m[0]));
  }
  return out;
}

// Splits `git [options] <verb> <rest…>`. Only the options named here may come
// before the verb, so no option's value is taken for the verb.
function parseGit(all, dir, vars) {
  let i = 0;
  for (; i < all.length; i++) {
    const word = all[i];
    if (word === "-C") dir = join(dir, expand(all[++i] ?? "", vars));
    else if (word === "-c") i++;
    else if (GIT_OPTIONS.has(word)) continue;
    else if (word.startsWith("-")) return { refused: `git ${word.split("=")[0]} is refused before the command. Name the directory with cd or -C.` };
    else break;
  }
  return { dir, verb: all[i] ?? "", rest: all.slice(i + 1) };
}

// The value of an option written `--name value`, `--name=value` or `-n value`.
function optionValue(rest, long, short) {
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === long || rest[i] === short) return rest[i + 1] ?? "";
    if (rest[i].startsWith(`${long}=`)) return rest[i].slice(long.length + 1);
  }
  return null;
}

export function createGate({ lead, taskApproved = [] } = {}) {
  const approved = new Set();
  // Areas the task itself names as approved: `pq.approved` in its metadata,
  // which whoever started the task set, outside this session.
  const fromTask = new Set(taskApproved.map((a) => String(a).toLowerCase()));

  function notApproved(area) {
    return approved.has(area) || fromTask.has(area)
      ? null
      : `Area ${area.toUpperCase()} has no recorded approval from the review, so nothing is published for it.`;
  }

  function checkPush(rest) {
    if (!lead) return "Only the lead pushes. Put what you would change in your report.";
    const positional = [];
    for (const word of rest) {
      if (!word.startsWith("-")) {
        positional.push(word);
      } else if (word === "--force" || word === "-f") {
        return "A forced push is refused. Use --force-with-lease on your own pq/ branch.";
      } else if (!PUSH_OPTIONS.test(word)) {
        return `git push ${word} is refused: push pq/<area id> branches, with -u at most.`;
      }
    }
    const refspecs = positional.slice(1);
    if (refspecs.length === 0) return "Name the remote and the branch you push, as pq/<area id>, so its approval can be checked.";
    for (const refspec of refspecs) {
      const area = areaOfBranch(refspec);
      if (!area) return `A push names only pq/<area id> branches, written out, with no destination after them: ${refspec} is refused.`;
      const reason = notApproved(area);
      if (reason) return reason;
    }
    return null;
  }

  function checkBranch(rest) {
    const flags = rest.filter((w) => w.startsWith("-"));
    const names = rest.filter((w) => !w.startsWith("-"));
    const removes = flags.some((f) => /^(-[dDmM]|--delete|--move)$/.test(f));
    const forces = flags.some((f) => /^(-f|--force)$/.test(f));
    // A name with no option that lists makes a branch.
    const makes = names.length > 0 && !flags.some((f) => /^(-l|-a|-r|--list|--all|--remotes|--contains|--no-contains|--merged|--no-merged|--points-at)/.test(f));
    if (!lead && (removes || forces || makes)) return ONLY_LEAD_BRANCHES;
    if (!removes && !forces) return null;
    // Forcing a branch names it first and where it goes second.
    const other = (removes ? names : names.slice(0, 1)).find((name) => !/^pq\//.test(name));
    return other ? `git branch changes ${other}, which is the person's. Only pq/ branches are yours to change.` : null;
  }

  function checkWorktree(rest, dir, vars) {
    const [action, ...args] = rest;
    if (!["add", "remove", "move"].includes(action)) return null;
    if (!lead && args.some((w) => /^(-b|-B|--orphan)$/.test(w))) return ONLY_LEAD_BRANCHES;
    const paths = [];
    for (let i = 0; i < args.length; i++) {
      if (/^(-b|-B|--reason)$/.test(args[i])) i++;
      else if (!args[i].startsWith("-")) paths.push(join(dir, expand(args[i], vars)));
    }
    // `add` takes the path first, then what to check out there.
    const targets = action === "add" ? paths.slice(0, 1) : paths;
    return targets.length > 0 && targets.every((path) => under(WORKTREE, path))
      ? null
      : `git worktree ${action} is refused outside the output folder's worktrees/ directory.`;
  }

  function checkGit(verb, rest, dir, vars) {
    if (verb === "push") return checkPush(rest);
    if (verb === "stash" && !/^(list|show)$/.test(rest[0] ?? "")) return "git stash is refused: the stash is shared with the person's checkout. To run the unchanged code, add a second worktree at the base commit under worktrees/.";
    if (verb === "update-ref") return "git update-ref is refused: branches other than your pq/ ones are the person's.";
    if (verb === "branch") return checkBranch(rest);
    if (verb === "worktree") return checkWorktree(rest, dir, vars);
    if (!TREE_CHANGING.has(verb)) return null;
    if (!lead && verb === "commit") return "Only the lead commits. Put what you would change in your report.";
    if (!under(WORKTREE, dir)) {
      return `git ${verb} changes a checkout. Do it in a worktree under the output folder's worktrees/ directory, never in the person's checkout.`;
    }
    if (!lead && (verb === "checkout" || verb === "switch") && rest.some((w) => /^(-b|-B|-c|-C|--create|--force-create|--orphan)$/.test(w))) {
      return ONLY_LEAD_BRANCHES;
    }
    if (verb === "checkout" || verb === "switch") {
      // -B and -C move a branch that exists, and branches are shared with the person's checkout.
      const moved = optionValue(rest, "--force-create", verb === "checkout" ? "-B" : "-C");
      if (moved !== null && !/^pq\//.test(moved)) return `git ${verb} would move ${moved || "a branch"}, which is the person's. Only pq/ branches are yours to change.`;
    }
    return null;
  }

  function checkGh(all) {
    if (!lead) return "Only the lead uses gh. Put what you found in your report.";
    const [group, ...rest] = all;
    if (group === "api") {
      return rest.some((word) => GH_API_WRITE.test(word))
        ? "gh api with a method, a field or an input is refused: it can write. Read with gh pr list or gh pr view --json, and open a pull request with gh pr create."
        : null;
    }
    let i = 0;
    while (rest[i]?.startsWith("-")) i += /^(-R|--repo)$/.test(rest[i]) ? 2 : 1;
    const action = rest[i] ?? "";
    const reads = GH_READS[group];
    if (reads === null || reads?.has(action)) return null;
    if (group === "pr" && action === "merge") return "Merging is the person's. Nothing is merged.";
    if (group === "pr" && action === "create") {
      const head = optionValue(rest, "--head", "-H");
      const area = head === null ? null : areaOfBranch(head.replace(/^[\w.-]+:/, ""));
      if (!area) return "Name the branch with --head pq/<area id>, so its approval can be checked.";
      return notApproved(area);
    }
    if (group === "pr") return `gh pr ${action} is refused: this Recipe opens pull requests and changes none, its own included.`;
    return `gh ${[group, action].filter(Boolean).join(" ")} is refused: this Recipe opens pull requests and writes nothing else to the Git host.`;
  }

  function checkBash(raw, cwd) {
    const command = withQuotedAsWords(withoutHeredocs(raw));
    if (GIT_ENV.test(command)) return "Setting GIT_DIR, GIT_WORK_TREE or the like is refused. Name the directory with cd or -C.";
    const vars = assignments(command);
    for (const m of command.matchAll(GIT)) {
      const here = directoryAt(command, m.index + m[0].length - m[1].length, cwd, vars);
      const local = { ...vars, PWD: here };
      const parsed = parseGit(words(m[1]), here, local);
      const reason = parsed.refused ?? checkGit(parsed.verb, parsed.rest, parsed.dir, local);
      if (reason) return reason;
    }
    for (const m of command.matchAll(GH)) {
      const reason = checkGh(words(m[1]));
      if (reason) return reason;
    }
    return null;
  }

  return {
    approved,

    // `details.reviews` of a review_artifacts result: { path, decision }. An
    // approval stands until a later review asks for changes to the same card;
    // a card left unreviewed changes nothing.
    recordReview(details) {
      for (const review of details?.reviews ?? []) {
        const area = areaOfCard(review.path);
        if (!area) continue;
        if (review.decision === "approved") approved.add(area);
        else if (review.decision === "changes_requested") approved.delete(area);
      }
    },

    // Rebuilds the approvals from every review answer in the session, oldest
    // first. The session's own record is the source on every host: a terminal
    // answers in the tool's result, and a host that pauses the task rewrites
    // that result when the task resumes, with no second tool_result event.
    replaceReviews(texts) {
      approved.clear();
      for (const text of texts) this.recordReview({ reviews: reviewsFromText(text) });
    },

    // Returns why a call is refused, or null to let it run.
    check(toolName, input, cwd = "") {
      if (toolName === "bash") return checkBash(String(input?.command ?? ""), cwd);
      if (!lead && (toolName === "write" || toolName === "edit")) {
        const file = join(cwd, String(input?.path ?? input?.file_path ?? ""));
        if (!under(VERIFICATION, file) && !under(WORKTREE, file)) {
          return "A subagent's write and edit tools reach only the output folder's verification/ directory and its own worktree.";
        }
      }
      return null;
    },
  };
}

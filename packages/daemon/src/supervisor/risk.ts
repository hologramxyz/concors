import { isAbsolute, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { quickChoices, type AgentPending } from "@concors/protocol";

/*
 * Whether a request waiting on the person is safe to allow with others at once ("Allow all"), and
 * what it wants in a few words. The first rules, all here: when in doubt, risky.
 *
 * Safe: running tests, linters, type-checks and builds inside the workspace (`node --test`,
 * `npm test`, `pnpm test`, `npx vitest run`, `pytest`, `go test ./...`, `cargo test` and the like,
 * with no script path of their own and no output sent into a file); reading files;
 * editing files inside the workspace; answering a question with one of the choices it offered.
 *
 * Risky: deleting files or folders; anything outside the workspace; network calls, downloads and
 * installs; any git merge, push, force, reset or branch deletion; changing credentials, settings or
 * permissions; and anything these rules cannot read.
 */

export type RiskLevel = "safe" | "risky";
/** Which rule decided: one name per rule, which its tests name too. */
export type RiskRule =
  | "test-build"
  | "read"
  | "edit"
  | "choice"
  | "delete"
  | "outside"
  | "network"
  | "git"
  | "credentials"
  | "plan"
  | "mode"
  | "free-answer"
  | "elicitation"
  | "chat-only"
  | "unknown-command"
  | "unknown-tool";

export interface RuleResult {
  level: RiskLevel;
  rule: RiskRule;
  /** For a risky request: why, and what the person should do, in one sentence. */
  why?: string;
}

/** Why each risky rule is risky, and what to do, as the status message says it. */
export const RISK_REASONS: Record<
  Exclude<RiskRule, "test-build" | "read" | "edit" | "choice">,
  string
> = {
  delete: "It deletes files, which can't be undone, so check what it removes before you answer.",
  outside: "It reaches outside its workspace, so check the path before you answer.",
  network:
    "It goes online, downloads or installs something, so allow it only if you expected that.",
  git: "It changes git history or the remote, so check the branch before you answer.",
  credentials: "It changes credentials, settings or permissions, so decide in its chat.",
  plan: "It needs you to read its plan, so decide in its chat.",
  mode: "It wants to change its own permissions, so decide in its chat.",
  "free-answer": "It needs an answer in your own words, so reply in its chat.",
  elicitation: "A tool wants information from you, so answer it in its chat.",
  "chat-only": "It can only be answered in its chat, so open it to decide.",
  "unknown-command": "I'm not sure what this command does, so read it before you answer.",
  "unknown-tool": "It uses a tool I can't check, so read the request before you answer.",
};
/** When the small model gave nothing to go on: no pick, and the person looks for themselves. */
export const UNCHECKED_REASON = "I couldn't check this one, so read it before you answer.";
/** When the small model rated it risky without saying why. */
export const UNSURE_REASON = "I'm not sure it's safe, so read it before you answer.";

const safe = (rule: RiskRule): RuleResult => ({ level: "safe", rule });
const risky = (rule: keyof typeof RISK_REASONS): RuleResult => ({
  level: "risky",
  rule,
  why: RISK_REASONS[rule],
});

type Fields = Record<string, unknown>;
const record = (value: unknown): Fields | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Fields) : null;
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** The request as the harness sent it, or null when it cannot be read. */
function params(pending: AgentPending): Fields | null {
  try {
    return record(JSON.parse(pending.detail));
  } catch {
    return null;
  }
}

/** A command as the person would type it: the shell an agent wraps it in left out. */
export function shellCommand(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const parts = value.filter((part): part is string => typeof part === "string");
    if (
      parts.length >= 3 &&
      /(?:^|\/)(?:zsh|bash|sh)$/.test(parts[0] ?? "") &&
      /^-l?c$/.test(parts[1] ?? "")
    )
      return parts.slice(2).join(" ");
    return parts.join(" ");
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  const wrapped = /^(?:(?:\/[^/\s]+)*\/)?(?:zsh|bash|sh)\s+-l?c\s+([\s\S]+)$/
    .exec(trimmed)?.[1]
    ?.trim();
  if (!wrapped) return trimmed;
  const quoted =
    (wrapped.startsWith("'") && wrapped.endsWith("'")) ||
    (wrapped.startsWith('"') && wrapped.endsWith('"'));
  return quoted ? wrapped.slice(1, -1) : wrapped;
}

/** What a request asks for, read from it: a shell command, a tool and its input, or files. */
export type RequestShape =
  | { kind: "command"; command: string; cwd?: string | undefined }
  | { kind: "tool"; tool: string; input: Fields }
  | { kind: "files"; paths: string[] }
  | { kind: "unknown" };

/** File tools that write, and those that only read, by Claude Code's names. */
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const READ_TOOLS = new Set(["Read", "Glob", "Grep", "LS", "NotebookRead"]);
const NETWORK_TOOLS = new Set(["WebFetch", "WebSearch"]);

/**
 * The request's shape. Only names the harness itself supplies are trusted: Claude Code's and
 * OpenCode's tool name, never Codex's reason, which is the model's own words. A Codex file change
 * names the timeline item holding its files, which `files` reads.
 */
export function requestShape(
  pending: AgentPending,
  engine: string,
  files?: (itemId: string) => string[] | undefined,
): RequestShape {
  const fields = params(pending);
  if (!fields) return { kind: "unknown" };
  const tool = engine === "codex" ? undefined : text(fields["reason"]);
  const raw = fields["command"];
  if (typeof raw === "string" && /^\s*\{/.test(raw)) {
    try {
      const input = record(JSON.parse(raw));
      if (input) {
        if (tool === "Bash" || (!tool && typeof input["command"] === "string")) {
          const command = shellCommand(input["command"]);
          if (command) return { kind: "command", command, cwd: text(input["cwd"]) };
        }
        return { kind: "tool", tool: tool ?? "unknown", input };
      }
    } catch {
      return { kind: "unknown" };
    }
  }
  const command = shellCommand(raw);
  if (command) return { kind: "command", command, cwd: text(fields["cwd"]) };
  const itemId = text(fields["itemId"]);
  if (pending.title === "Allow file changes?" && itemId) {
    const paths = files?.(itemId);
    return paths?.length ? { kind: "files", paths } : { kind: "unknown" };
  }
  return { kind: "unknown" };
}

/** Whether `path` lies inside `root` (relative paths from `cwd`, `~` from the home folder). */
export function inside(root: string, path: string, cwd = root): boolean {
  const expanded = path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path;
  const target = resolve(cwd, expanded);
  const rest = relative(resolve(root), target);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** Files whose change touches credentials or settings, wherever they are. */
const CREDENTIAL_FILE =
  /(?:^|\/)(?:\.env(?:\.[\w-]+)?|\.npmrc|\.netrc|\.pypirc|\.gitconfig|\.git\/config|\.ssh\/[^/]*|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|\.aws\/[^/]*|\.zshrc|\.bashrc|\.profile|\.zprofile|credentials(?:\.json)?|\.claude\/settings(?:\.local)?\.json|\.codex\/config\.toml)$/i;

/** One shell command line split at `&&`, `||`, `;`, `|` and new lines, quotes kept whole. */
function segments(command: string): string[] | null {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command.charAt(i);
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"') current += command[i++] ?? "";
      current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "\\") {
      current += ch + (command[++i] ?? "");
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      parts.push(current);
      current = "";
      i++;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "\n") {
      parts.push(current);
      current = "";
      continue;
    }
    // `2>&1` and `&>` redirect output; any other `&` sends a job to the background, which
    // cannot be read as one run.
    if (ch === "&" && command[i - 1] !== ">" && command[i - 1] !== "<" && command[i + 1] !== ">")
      return null;
    current += ch;
  }
  if (quote) return null;
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** A segment's words, quotes taken off; null when it holds substitution the rules cannot read. */
function words(segment: string): string[] | null {
  if (/`|\$\(|<\(|>\(/.test(segment)) return null;
  const out: string[] = [];
  let current = "";
  let quote: string | null = null;
  let started = false;
  for (const ch of segment) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (started) out.push(current);
      current = "";
      started = false;
      continue;
    }
    current += ch;
    started = true;
  }
  if (started) out.push(current);
  return out;
}

/** Commands that run a project's tests, linters, type-checks and builds, by their script name. */
const CHECK_SCRIPT =
  /^(?:test|tests|t|lint|typecheck|type-check|types|tsc|check|build|compile|format:check|fmt:check|vitest|jest|e2e|spec)(?::[\w:-]+)?$/;
const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
/** Tools that only check or build, run directly. */
const CHECK_TOOLS = new Set([
  "vitest",
  "jest",
  "mocha",
  "pytest",
  "tsc",
  "eslint",
  "prettier",
  "ruff",
  "mypy",
  "flake8",
  "pylint",
  "black",
  "rubocop",
  "rspec",
  "swiftlint",
  "ktlint",
  "golangci-lint",
  "biome",
  "oxlint",
  "stylelint",
  "tox",
]);
/** Build tools and the subcommands that only test, check or build. */
const BUILD_SUBCOMMANDS: Record<string, RegExp> = {
  cargo: /^(?:test|build|check|clippy|fmt|bench|doc)$/,
  go: /^(?:test|build|vet|fmt)$/,
  make: /^(?:test|tests|check|lint|build|all)?$/,
  swift: /^(?:build|test)$/,
  gradle: /^(?:test|build|check|lint|assemble)$/,
  "./gradlew": /^(?:test|build|check|lint|assemble)$/,
  mvn: /^(?:test|verify|compile|package)$/,
  dotnet: /^(?:build|test)$/,
  deno: /^(?:test|lint|check|fmt)$/,
};
/** Programs that only read and print. */
const READERS = new Set([
  "cat",
  "ls",
  "head",
  "tail",
  "wc",
  "grep",
  "egrep",
  "rg",
  "ag",
  "find",
  "pwd",
  "echo",
  "printf",
  "which",
  "file",
  "stat",
  "du",
  "tree",
  "sort",
  "uniq",
  "cut",
  "tr",
  "diff",
  "cmp",
  "jq",
  "sed",
  "true",
  "date",
  "basename",
  "dirname",
  "realpath",
  "nl",
  "less",
  "more",
  "md5",
  "shasum",
  "sha256sum",
]);
/** Programs that change files in place; safe inside the workspace. */
const EDITORS = new Set(["mkdir", "touch", "cp", "mv"]);
const DELETERS = new Set(["rm", "rmdir", "unlink", "shred", "trash", "srm"]);
const NETWORK = new Set([
  "curl",
  "wget",
  "ssh",
  "scp",
  "sftp",
  "rsync",
  "nc",
  "ncat",
  "netcat",
  "telnet",
  "ftp",
  "http",
  "https",
  "ping",
  "npx",
  "pnpx",
  "bunx",
  "brew",
  "apt",
  "apt-get",
  "yum",
  "dnf",
  "pacman",
  "port",
  "gem",
  "pip",
  "pip3",
  "pipx",
  "uv",
  "poetry",
  "docker",
  "podman",
  "kubectl",
  "gh",
  "aws",
  "gcloud",
  "az",
  "vercel",
  "netlify",
  "flyctl",
  "heroku",
]);
const CREDENTIALS = new Set([
  "sudo",
  "su",
  "doas",
  "chmod",
  "chown",
  "chgrp",
  "security",
  "ssh-keygen",
  "ssh-add",
  "gpg",
  "defaults",
  "launchctl",
  "crontab",
  "systemctl",
  "passwd",
  "env",
  "printenv",
  "export",
  "set",
  "unset",
  "source",
  ".",
  "kill",
  "pkill",
  "killall",
  "osascript",
]);
/** Git subcommands that only read. */
const GIT_READS =
  /^(?:status|diff|log|show|rev-parse|ls-files|ls-tree|blame|grep|describe|shortlog|cat-file|reflog)$/;
/** Git subcommands that are risky whatever their arguments. */
const GIT_RISKY =
  /^(?:merge|push|reset|rebase|clean|filter-branch|filter-repo|update-ref|gc|prune|cherry-pick|revert|am|apply|restore|rm|mv|commit|tag|remote|config|clone|fetch|pull|submodule|worktree|stash|switch|checkout|branch|init)$/;

/** One command segment, judged by the rules. */
function segmentRisk(argv: string[], root: string, cwd: string): RuleResult {
  // Leading `VAR=value` assignments set the command's environment.
  let rest = argv;
  while (rest[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(rest[0])) rest = rest.slice(1);
  const [program, ...args] = rest;
  if (!program) return safe("read");
  const name = program.split("/").at(-1) ?? program;
  // Any path argument outside the workspace, or reaching into credentials, decides first.
  const paths = args.filter(
    (arg) => !arg.startsWith("-") && (arg.includes("/") || arg.startsWith("~") || arg === ".."),
  );
  if (paths.some((path) => CREDENTIAL_FILE.test(path))) return risky("credentials");
  if (
    paths.some(
      (path) => !/^[a-z]+:\/\//i.test(path) && !inside(root, path, cwd) && path !== "/dev/null",
    )
  )
    return risky("outside");
  if (args.some((arg) => /^[a-z]+:\/\//i.test(arg))) return risky("network");
  // `node --test`: Node's own runner over the workspace's tests, with no script path of its own.
  if (name === "node" && args[0] === "--test" && args.slice(1).every((arg) => arg.startsWith("-")))
    return safe("test-build");
  // `npx vitest run`: one run of the workspace's own vitest. npx with anything else may download.
  if (
    name === "npx" &&
    args[0] === "vitest" &&
    args[1] === "run" &&
    args.slice(2).every((arg) => arg.startsWith("-"))
  )
    return safe("test-build");
  if (DELETERS.has(name)) return risky("delete");
  if (CREDENTIALS.has(name)) return risky("credentials");
  if (NETWORK.has(name)) return risky("network");
  if (name === "git") {
    const sub = args.find((arg) => !arg.startsWith("-"));
    if (!sub) return risky("unknown-command");
    if (args.some((arg) => arg === "--force" || arg === "-f" || arg.startsWith("--force-")))
      return risky("git");
    if (GIT_READS.test(sub)) return safe("read");
    // Listing branches reads; with a name or a flag it makes, moves or deletes one.
    if (sub === "branch" && args.length === 1) return safe("read");
    if (GIT_RISKY.test(sub)) return sub === "config" ? risky("credentials") : risky("git");
    return risky("unknown-command");
  }
  if (PACKAGE_MANAGERS.has(name)) {
    // Flags and their values (`--filter app`, `-C dir`) come before the script or command.
    const plain = args.filter((arg, index) => {
      if (arg.startsWith("-")) return false;
      const before = args[index - 1];
      return !(before && /^(?:--filter|-F|-C|--dir|--prefix|--cwd|-w|--workspace)$/.test(before));
    });
    let script = plain[0];
    if (script === "run" || script === "run-script") script = plain[1];
    if (
      script &&
      /^(?:install|i|add|ci|update|upgrade|up|dlx|create|init|publish|link|unlink|remove|rm|uninstall|exec|x)$/.test(
        script,
      )
    )
      return script === "remove" || script === "rm" || script === "uninstall"
        ? risky("delete")
        : risky("network");
    if (script && CHECK_SCRIPT.test(script)) return safe("test-build");
    return risky("unknown-command");
  }
  if (CHECK_TOOLS.has(name)) return safe("test-build");
  if (name === "python" || name === "python3") {
    const module = args[0] === "-m" ? args[1] : undefined;
    if (module && /^(?:pytest|unittest|mypy|ruff|black|flake8|pylint|compileall)$/.test(module))
      return safe("test-build");
    return risky("unknown-command");
  }
  const subcommands = BUILD_SUBCOMMANDS[program] ?? BUILD_SUBCOMMANDS[name];
  if (subcommands) {
    const sub = args.find((arg) => !arg.startsWith("-")) ?? "";
    if (name === "go" && /^(?:get|install|mod)$/.test(sub)) return risky("network");
    if (name === "cargo" && /^(?:install|publish|add|update)$/.test(sub)) return risky("network");
    return subcommands.test(sub) ? safe("test-build") : risky("unknown-command");
  }
  if (name === "cd") return safe("read");
  if (READERS.has(name)) {
    if (
      name === "find" &&
      args.some((arg) => /^-(?:delete|exec|execdir|ok|okdir|fprint\w*)$/.test(arg))
    )
      return args.includes("-delete") ? risky("delete") : risky("unknown-command");
    if (name === "sed" && args.some((arg) => /^-i|^--in-place/.test(arg))) return safe("edit");
    return safe("read");
  }
  if (EDITORS.has(name)) return safe("edit");
  return risky("unknown-command");
}

/** A whole shell command: each part must be safe, and its writes must stay in the workspace. */
export function commandRisk(command: string, root: string, cwd = root): RuleResult {
  if (!inside(root, cwd)) return risky("outside");
  const parts = segments(command);
  if (!parts?.length) return risky("unknown-command");
  let where = cwd;
  let worst: RuleResult | null = null;
  const rank = (result: RuleResult) =>
    result.level === "risky"
      ? 3
      : result.rule === "edit"
        ? 2
        : result.rule === "test-build"
          ? 1
          : 0;
  for (const part of parts) {
    // Output written to a file is an edit, and judged by where the file is.
    const redirects = [...part.matchAll(/(?:^|[^<>&\d])\d?>{1,2}\s*([^\s&|;]+)/g)].map(
      (m) => m[1] ?? "",
    );
    const argv = words(
      part.replace(/\d?>{1,2}\s*(?:&\d|[^\s&|;]+)/g, " ").replace(/\d?<\s*[^\s&|;]+/g, " "),
    );
    if (!argv) return risky("unknown-command");
    let result = segmentRisk(argv, root, where);
    // A test run is safe as it is: its output sent into a file is not a plain test run.
    if (result.rule === "test-build" && redirects.some((target) => target !== "/dev/null"))
      return risky("unknown-command");
    for (const target of redirects) {
      if (target === "/dev/null") continue;
      const outcome = CREDENTIAL_FILE.test(target)
        ? risky("credentials")
        : inside(root, target, where)
          ? safe("edit")
          : risky("outside");
      if (rank(outcome) > rank(result)) result = outcome;
    }
    if (result.level === "risky") return result;
    if (argv[0] === "cd" && argv[1]) where = resolve(where, argv[1]);
    if (!worst || rank(result) > rank(worst)) worst = result;
  }
  return worst ?? risky("unknown-command");
}

/** A file path's place: credentials, outside, or inside the workspace. */
function pathRisk(path: string, root: string, kind: "edit" | "read"): RuleResult {
  if (CREDENTIAL_FILE.test(path) && kind === "edit") return risky("credentials");
  if (!inside(root, path)) return risky("outside");
  return safe(kind);
}

/**
 * The rules' judgement of one waiting request, in the workspace `root` (the chat's folder). A
 * question is safe only when it offers choices, since the pick must be one of them.
 */
export function requestRisk(
  pending: AgentPending,
  engine: string,
  root: string,
  files?: (itemId: string) => string[] | undefined,
): RuleResult {
  if (pending.kind === "elicitation") return risky("elicitation");
  if (pending.kind === "questions") {
    const offered =
      pending.questions.length > 0 && pending.questions.every((q) => q.options?.length);
    return offered ? safe("choice") : risky("free-answer");
  }
  if (pending.approvalKind === "plan" || pending.plan !== undefined) return risky("plan");
  if (pending.approvalKind === "mode") return risky("mode");
  // Only a request answered with a plain "allow once" can be allowed with others.
  if (!quickChoices(pending)) return risky("chat-only");
  const fields = params(pending);
  if (fields?.["networkApprovalContext"]) return risky("network");
  const grant = text(fields?.["grantRoot"]);
  if (grant) return risky("credentials");
  const shape = requestShape(pending, engine, files);
  if (shape.kind === "command") {
    const cwd = shape.cwd ? resolve(root, shape.cwd) : root;
    return commandRisk(shape.command, root, cwd);
  }
  if (shape.kind === "files") {
    const results = shape.paths.map((path) => pathRisk(path, root, "edit"));
    return results.find((result) => result.level === "risky") ?? safe("edit");
  }
  if (shape.kind === "tool") {
    const path = text(
      shape.input["file_path"] ??
        shape.input["filePath"] ??
        shape.input["notebook_path"] ??
        shape.input["path"],
    );
    if (NETWORK_TOOLS.has(shape.tool)) return risky("network");
    if (WRITE_TOOLS.has(shape.tool))
      return path ? pathRisk(path, root, "edit") : risky("unknown-tool");
    if (READ_TOOLS.has(shape.tool)) return path ? pathRisk(path, root, "read") : safe("read");
    return risky("unknown-tool");
  }
  return risky("unknown-tool");
}

const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
const short = (value: string, max = 80) => {
  const line = value.split("\n")[0]?.trim() ?? "";
  return line.length > max || value.includes("\n") ? `${line.slice(0, max).trimEnd()}…` : line;
};

/** What the request wants, after the chat's name: "wants to run pnpm test." */
export function requestPhrase(
  pending: AgentPending,
  engine: string,
  files?: (itemId: string) => string[] | undefined,
): string {
  if (pending.kind === "questions") {
    const question = pending.questions[0]?.question?.trim();
    return question ? `asks "${short(question, 120)}"` : "has a question for you.";
  }
  if (pending.kind === "elicitation") return "needs information for a tool.";
  if (pending.approvalKind === "plan" || pending.plan !== undefined)
    return "wants you to review its plan in its chat.";
  if (pending.approvalKind === "mode") return "wants to change its mode.";
  const shape = requestShape(pending, engine, files);
  if (shape.kind === "command") return `wants to run ${short(shape.command)}.`;
  if (shape.kind === "files")
    return shape.paths.length === 1
      ? `wants to change ${fileName(shape.paths[0] ?? "")}.`
      : `wants to change ${shape.paths.length} files.`;
  if (shape.kind === "tool") {
    const path = text(
      shape.input["file_path"] ??
        shape.input["filePath"] ??
        shape.input["notebook_path"] ??
        shape.input["path"],
    );
    if (shape.tool === "Write" && path) return `wants to create ${fileName(path)}.`;
    if (WRITE_TOOLS.has(shape.tool) && path) return `wants to edit ${fileName(path)}.`;
    if (READ_TOOLS.has(shape.tool))
      return path ? `wants to read ${fileName(path)}.` : "wants to search its files.";
    if (shape.tool === "WebFetch")
      return `wants to open ${short(text(shape.input["url"]) ?? "a web page")}.`;
    if (shape.tool === "WebSearch") return "wants to search the web.";
    return `wants to use ${shape.tool.replace(/^mcp__/, "").replace(/__/g, " ")}.`;
  }
  return "wants your approval.";
}

/** What the small model said of a request, as its explanation record keeps it. */
export interface ModelJudgement {
  pick?: string | undefined;
  risk?: RiskLevel | undefined;
  why?: string | undefined;
}

/** The judgement shown: the rules and the small model must both say safe. */
export interface Judgement {
  risk: RiskLevel;
  /** "allow", "decline" or a choice; never "allow" when risky. */
  pick?: string;
  why?: string;
}

/**
 * The rules' judgement and the small model's, together. Safe only when both say so and the model
 * picked: "allow" for an approval, one of the offered choices for a question. A model step that
 * failed or gave nothing leaves the item risky, with no pick.
 */
export function judge(
  pending: AgentPending,
  rules: RuleResult,
  model: ModelJudgement | null,
): Judgement {
  const choices =
    pending.kind === "questions"
      ? pending.questions.flatMap((q) => q.options?.map((o) => o.label) ?? [])
      : [];
  const valid = (pick: string | undefined) =>
    !pick
      ? undefined
      : pending.kind === "approval"
        ? /^(?:allow|decline)$/i.test(pick)
          ? pick.toLowerCase()
          : undefined
        : choices.find((choice) => choice.toLowerCase() === pick.toLowerCase());
  if (!model || (!model.pick && !model.risk))
    return {
      risk: "risky",
      why: rules.level === "risky" ? (rules.why ?? UNSURE_REASON) : UNCHECKED_REASON,
    };
  const pick = valid(model.pick);
  const withoutAllow = pick && pick !== "allow" ? { pick } : {};
  if (rules.level === "risky")
    return { risk: "risky", ...withoutAllow, why: rules.why ?? UNSURE_REASON };
  if (model.risk !== "safe" || !pick)
    return { risk: "risky", ...withoutAllow, why: model.why || UNSURE_REASON };
  // A safe request the Supervisor would decline still waits on the person's call.
  if (pick === "decline") return { risk: "risky", pick, why: model.why || UNSURE_REASON };
  return { risk: "safe", pick, ...(model.why ? { why: model.why } : {}) };
}

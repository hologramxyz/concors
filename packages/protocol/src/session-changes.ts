import { z } from "zod";

/**
 * Per-session change tracking: which files in a workspace's Git checkout each agent session
 * changed, so one session's edits can be reviewed, committed or sent as a pull request without
 * the others'. Sessions keep sharing one folder (no worktree each); this is bookkeeping on top.
 *
 * Everything here is additive. A daemon advertises `SESSION_CHANGES_CAPABILITY`; clients only send
 * `changes.request` to such a daemon, and older clients drop the new optional `AgentInfo` fields
 * (`changes`, `fileOverlaps`) when they parse a session.
 */
export const SESSION_CHANGES_CAPABILITY = "session-changes-v1";

const Id = z.string().uuid();
/** A path relative to the checkout's top folder, with forward slashes, as Git prints it. */
const RepoPath = z.string().min(1).max(4096);

/** How many files one session's list keeps; past it the oldest-changed stop being tracked. */
export const MAX_SESSION_CHANGE_FILES = 500;
/** How many of a session's files `list` returns with their diffs. */
export const MAX_LISTED_CHANGE_FILES = 200;
/** One file's diff in `list`, in characters; longer ones are cut and marked `truncated`. */
export const MAX_CHANGE_DIFF = 100_000;

/**
 * The summary every session row carries: absent while the session has no uncommitted changes
 * (or its folder is not a Git checkout). `updatedAt` is when one of its files last changed.
 */
export const SessionChangesSummarySchema = z.object({
  files: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
});
export type SessionChangesSummary = z.infer<typeof SessionChangesSummarySchema>;

/**
 * Another session in the same checkout has uncommitted changes to a file this one just changed
 * too. Both sessions carry one, each naming the other. `waiting` is set once the person chose
 * "Wait for it": this session's queued instructions stay paused until the other's turn ends.
 */
export const FileOverlapSchema = z.object({
  id: Id,
  sessionId: Id,
  path: RepoPath,
  createdAt: z.string().datetime(),
  waiting: z.boolean().default(false),
});
export type FileOverlap = z.infer<typeof FileOverlapSchema>;
/** Overlaps one session keeps; the oldest go first. */
export const MAX_FILE_OVERLAPS = 8;

export const SessionChangeFileSchema = z.object({
  path: RepoPath,
  /** The file's old path, for a rename Git detected. */
  from: RepoPath.optional(),
  status: z.enum(["modified", "added", "deleted", "renamed"]),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  changedAt: z.string().datetime(),
  /** The file's unified diff against the last commit, without Git's header lines. */
  diff: z.string().max(MAX_CHANGE_DIFF),
  truncated: z.boolean().optional(),
  binary: z.boolean().optional(),
});
export type SessionChangeFile = z.infer<typeof SessionChangeFileSchema>;

export const SessionChangesSchema = z.object({
  sessionId: Id,
  /** The checkout's top folder, or null when the session's folder is not in a Git checkout. */
  root: z.string().max(4096).nullable(),
  /** The checked-out branch; null when detached or not a checkout. */
  branch: z.string().max(255).nullable(),
  /**
   * The branch pull requests go to, from the remote's HEAD; null when unknown. When the checkout
   * is on it, Open PR needs a new branch.
   */
  defaultBranch: z.string().max(255).nullable(),
  /** Whether the checkout has a GitHub remote, which Open PR needs. */
  gitHub: z.boolean(),
  /** A first line for the commit, from the session's title. */
  message: z.string().max(200),
  files: z.array(SessionChangeFileSchema).max(MAX_LISTED_CHANGE_FILES),
  /** Files beyond `files`, still tracked but not listed. */
  more: z.number().int().nonnegative(),
});
export type SessionChanges = z.infer<typeof SessionChangesSchema>;

const BranchName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  // Git's own rules (check-ref-format) are checked again on the machine; this catches typing.
  .regex(/^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)[^\s~^:?*[\\]+(?<![./])$/, {
    message: "Use a branch name without spaces or special characters",
  })
  .refine((name) => !/\p{Cc}/u.test(name), "Use a branch name without control characters");
const CommitMessage = z.string().trim().min(1).max(10_000);
const Paths = z.array(RepoPath).min(1).max(MAX_SESSION_CHANGE_FILES);

export const SessionChangesOperationSchema = z.discriminatedUnion("kind", [
  /** The session's changed files with their diffs, refreshed from Git first. */
  z.object({ kind: z.literal("list"), sessionId: Id }),
  /**
   * Commits exactly `paths` (which must all be the session's) on the checked-out branch. Other
   * staged or changed files stay as they were. `branch` first makes a new branch from the current
   * one and switches the folder to it.
   */
  z.object({
    kind: z.literal("commit"),
    sessionId: Id,
    paths: Paths,
    message: CommitMessage,
    branch: BranchName.optional(),
  }),
  /**
   * Commits `paths` as `commit` does (on `branch`, made from the current one when it differs),
   * pushes that branch and opens a pull request into the default branch, or returns the one
   * already open for it.
   */
  z.object({
    kind: z.literal("open-pr"),
    sessionId: Id,
    paths: Paths,
    message: CommitMessage,
    title: z.string().trim().min(1).max(256),
    body: z.string().max(60_000).default(""),
    branch: BranchName,
  }),
  /** Stops tracking `paths` (or every file) for the session; the files themselves are untouched. */
  z.object({
    kind: z.literal("clear"),
    sessionId: Id,
    paths: z.array(RepoPath).max(500).optional(),
  }),
  /** Answers a same-file warning: wait for the other session's turn, or keep going (dismiss). */
  z.object({
    kind: z.literal("overlap"),
    sessionId: Id,
    overlapId: Id,
    action: z.enum(["wait", "dismiss"]),
  }),
]);
export type SessionChangesOperation = z.infer<typeof SessionChangesOperationSchema>;

export const SessionChangesRequestSchema = z.object({
  type: z.literal("changes.request"),
  requestId: Id,
  operation: SessionChangesOperationSchema,
});
export type SessionChangesRequest = z.infer<typeof SessionChangesRequestSchema>;

export const SessionChangesResultSchema = z.object({
  type: z.literal("changes.result"),
  requestId: Id,
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("listed"), changes: SessionChangesSchema }),
    z.object({
      status: z.literal("committed"),
      sha: z.string().regex(/^[0-9a-f]{40,64}$/),
      branch: z.string().max(255).nullable(),
      files: z.number().int().nonnegative(),
    }),
    z.object({
      status: z.literal("pull-request"),
      sha: z.string().regex(/^[0-9a-f]{40,64}$/),
      branch: z.string().max(255),
      number: z.number().int().positive(),
      url: z.string().url(),
      /** False when a pull request was already open for the branch and the commit joined it. */
      created: z.boolean(),
      repository: z.object({ owner: z.string().max(100), name: z.string().max(100) }),
    }),
    z.object({ status: z.literal("updated") }),
    z.object({ status: z.literal("error"), message: z.string().max(2000) }),
  ]),
});
export type SessionChangesResult = z.infer<typeof SessionChangesResultSchema>;

/**
 * Whether Overview lists a session under "Ready for review": it finished (nothing running or
 * waiting on the person) and left uncommitted changes. Pure, so every client decides alike.
 */
export function readyForReview(agent: {
  status: string;
  pending?: readonly unknown[];
  changes?: SessionChangesSummary | undefined;
}): boolean {
  return (
    !!agent.changes &&
    agent.changes.files > 0 &&
    !["starting", "working", "needs_input"].includes(agent.status) &&
    !agent.pending?.length
  );
}

/** "3 files changed", for the session header and Overview. */
export function changedFilesLabel(files: number): string {
  return `${files} ${files === 1 ? "file" : "files"} changed`;
}

import { z } from "zod";

/**
 * Reviewing and shipping what a chat changed: the folder's Git state, its changes in three scopes,
 * and commit, push and create pull request. Everything runs on the machine holding the folder,
 * with its own Git and GitHub credentials.
 */
export const GIT_REVIEW_CAPABILITY = "chat-git-review";
export const MAX_REVIEW_FILES = 2000;
/** One file's patch; a longer one is cut and marked. */
export const MAX_REVIEW_PATCH = 512 * 1024;
export const MAX_COMMIT_MESSAGE = 20_000;
export const MAX_COMMIT_PATHS = 2000;

const Id = z.string().uuid();
const Path = z.string().min(1).max(4096);
const Branch = z.string().min(1).max(255);
const Sha = z.string().regex(/^[0-9a-f]{40,64}$/);

/**
 * `uncommitted`: the work tree against the last commit, untracked files included.
 * `branch`: the work tree against where the branch left its base branch.
 * `last-turn`: the work tree against how it was when the chat's latest turn began.
 */
export const GitReviewScopeSchema = z.enum(["uncommitted", "branch", "last-turn"]);
export type GitReviewScope = z.infer<typeof GitReviewScopeSchema>;

export const GitReviewFileSchema = z.object({
  /** From the repository's top, with forward slashes. */
  path: Path,
  change: z.enum(["added", "modified", "deleted", "renamed"]),
  /** Where a renamed file was. */
  from: Path.optional(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  /** No line counts or patch: a binary file, or a new file too large to read. */
  binary: z.boolean(),
});
export type GitReviewFile = z.infer<typeof GitReviewFileSchema>;

export const GitStateSchema = z.object({
  /** The repository's top folder on the machine. */
  root: z.string().max(4096),
  /** Null when no branch is checked out. */
  branch: Branch.nullable(),
  /** Null before the first commit. */
  head: Sha.nullable(),
  /** The branch pull requests are opened against, as Git knows it locally. */
  baseBranch: Branch.nullable(),
  /** Commits on this branch that the base branch lacks. */
  aheadOfBase: z.number().int().nonnegative(),
  /** Where the branch pushes; null until it has been pushed. */
  upstream: z
    .object({
      remote: z.string().max(255),
      branch: Branch,
      ahead: z.number().int().nonnegative(),
      behind: z.number().int().nonnegative(),
    })
    .nullable(),
  /** The remote a push goes to; null when the repository has none. */
  remote: z.string().max(255).nullable(),
  uncommitted: z.number().int().nonnegative(),
  conflicted: z.boolean(),
  /** Something unfinished that commits must wait for. */
  operation: z.enum(["merge", "rebase", "cherry-pick", "revert"]).nullable(),
  /** `owner/name` where pull requests are opened; null when no remote is on github.com. */
  gitHub: z.string().max(200).nullable(),
  /** The chat named in the request has a turn to compare with. */
  lastTurn: z.boolean(),
});
export type GitState = z.infer<typeof GitStateSchema>;

const Target = {
  epoch: Id,
  projectId: Id,
  /** One of the project's folders; the project's own when absent. */
  directory: z.string().min(1).max(4096).optional(),
  /** A direct child repository of a folder that is not one itself. */
  folder: z.string().min(1).max(255).optional(),
};
const Review = {
  ...Target,
  scope: GitReviewScopeSchema,
  /** The chat whose latest turn `last-turn` compares with. */
  sessionId: Id.optional(),
};

export const GitOperationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status"), ...Target, sessionId: Id.optional() }),
  z.object({ kind: z.literal("changes"), ...Review }),
  z.object({ kind: z.literal("diff"), ...Review, path: Path }),
  z.object({
    kind: z.literal("commit"),
    ...Target,
    message: z.string().trim().min(1).max(MAX_COMMIT_MESSAGE),
    /** Only these files, from the repository's top; everything changed when absent. */
    paths: z.array(Path).min(1).max(MAX_COMMIT_PATHS).optional(),
    /** Create this branch from the current commit and commit there. */
    branch: Branch.optional(),
    /** The review `paths` were chosen in, which decides the old names that go with renames. */
    scope: GitReviewScopeSchema.optional(),
    sessionId: Id.optional(),
  }),
  z.object({ kind: z.literal("push"), ...Target }),
  z.object({
    kind: z.literal("create-pull-request"),
    ...Target,
    title: z.string().trim().min(1).max(256),
    body: z.string().max(65_536).optional(),
    /** The repository's default branch when absent. */
    base: Branch.optional(),
    draft: z.boolean().optional(),
  }),
]);
export type GitOperation = z.infer<typeof GitOperationSchema>;

export const GitRequestSchema = z.object({
  type: z.literal("git.request"),
  requestId: Id,
  operation: GitOperationSchema,
});
export type GitRequest = z.infer<typeof GitRequestSchema>;

export const GitResultSchema = z.object({
  type: z.literal("git.result"),
  requestId: Id,
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("status"), state: GitStateSchema }),
    z.object({
      status: z.literal("changes"),
      scope: GitReviewScopeSchema,
      files: z.array(GitReviewFileSchema).max(MAX_REVIEW_FILES),
      truncated: z.boolean(),
    }),
    z.object({
      status: z.literal("diff"),
      path: Path,
      /** A unified diff; empty for a binary file. */
      patch: z.string().max(MAX_REVIEW_PATCH),
      binary: z.boolean(),
      truncated: z.boolean(),
    }),
    z.object({ status: z.literal("committed"), sha: Sha, state: GitStateSchema }),
    z.object({ status: z.literal("pushed"), state: GitStateSchema }),
    z.object({
      status: z.literal("pull-request-created"),
      repository: z.string().max(200),
      number: z.number().int().positive(),
      url: z
        .string()
        .max(2048)
        .regex(/^https:\/\/github\.com\//),
    }),
    /** The folder is not in a Git repository. */
    z.object({ status: z.literal("no-repository") }),
    /** `last-turn` was asked for a chat with no recorded turn in this repository. */
    z.object({ status: z.literal("no-turn") }),
    /** The machine has no GitHub credentials; nothing was created. */
    z.object({ status: z.literal("signed-out"), message: z.string().max(1000) }),
    z.object({ status: z.literal("error"), message: z.string().max(1000) }),
  ]),
});
export type GitResult = z.infer<typeof GitResultSchema>;

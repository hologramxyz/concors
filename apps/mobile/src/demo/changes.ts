import type {
  SessionChangeFile,
  SessionChangesOperation,
  SessionChangesResult,
  SessionChangesSummary,
} from "@concors/protocol";

/**
 * The demo chat's uncommitted changes, only when the demo is opened with `?demo-session-changes`,
 * so the phone's Review changes specs and screenshots have something to review without changing
 * the demo everyone else gets. Commit and Open PR are simulated: they only empty the list.
 */
export const SESSION_CHANGES_FLAG = "demo-session-changes";

const REPOSITORY = { owner: "concors-demo", name: "mobile" };

function demoFiles(now: string): SessionChangeFile[] {
  return [
    {
      path: "apps/mobile/src/launch/checklist.ts",
      status: "modified",
      added: 6,
      removed: 2,
      changedAt: now,
      diff: [
        "@@ -1,6 +1,10 @@",
        " export const checklist = [",
        '-  "Screenshots",',
        '-  "Release notes",',
        '+  "Screenshots for every phone size",',
        '+  "Release notes in plain words",',
        '+  "Privacy answers",',
        '+  "Test sign-in for review",',
        " ];",
        "+",
        "+export const reviewers = 2;",
        '+export const launchDay = "Thursday";',
      ].join("\n"),
    },
    {
      path: "apps/mobile/src/launch/notes.md",
      status: "added",
      added: 4,
      removed: 0,
      changedAt: now,
      diff: [
        "@@ -0,0 +1,4 @@",
        "+# Launch notes",
        "+",
        "+- Chat from your phone.",
        "+- Review a chat's changes and open a pull request.",
      ].join("\n"),
    },
  ];
}

export function demoSessionChanges(sessionId: string, message: string) {
  let files = demoFiles(new Date().toISOString());
  const keep = (paths: readonly string[]) => {
    files = files.filter((file) => !paths.includes(file.path));
  };
  const sha = () =>
    Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return {
    /** The row field the chat carries; absent once nothing is left to review. */
    summary(): SessionChangesSummary | undefined {
      if (!files.length) return undefined;
      return {
        files: files.length,
        added: files.reduce((sum, file) => sum + file.added, 0),
        removed: files.reduce((sum, file) => sum + file.removed, 0),
        updatedAt: files.reduce(
          (last, file) => (file.changedAt > last ? file.changedAt : last),
          "",
        ),
      };
    },
    handle(operation: SessionChangesOperation): SessionChangesResult["outcome"] {
      if (operation.sessionId !== sessionId)
        return { status: "error", message: "This chat has no changes in the demo." };
      switch (operation.kind) {
        case "list":
          return {
            status: "listed",
            changes: {
              sessionId,
              root: "/home/alex/concors",
              branch: "main",
              defaultBranch: "main",
              gitHub: true,
              message,
              files,
              more: 0,
            },
          };
        case "commit":
          keep(operation.paths);
          return {
            status: "committed",
            sha: sha(),
            branch: "main",
            files: operation.paths.length,
          };
        case "open-pr":
          keep(operation.paths);
          return {
            status: "pull-request",
            sha: sha(),
            branch: operation.branch,
            number: 128,
            url: `https://github.com/${REPOSITORY.owner}/${REPOSITORY.name}/pull/128`,
            created: true,
            repository: REPOSITORY,
          };
        case "clear":
          keep(operation.paths ?? files.map((file) => file.path));
          return { status: "updated" };
        case "clear-merged":
          return { status: "cleared", files: 0, kept: files.length, base: "main" };
        case "overlap":
          return { status: "updated" };
      }
    },
  };
}

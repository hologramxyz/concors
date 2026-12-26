import type { AgentInfo, GitReviewFile } from "@concors/protocol";
import { useGitReview } from "./use-git-review";

export interface ChangeSummary {
  /** Null when no branch is checked out, or before the first read. */
  branch: string | null;
  files: number;
  additions: number;
  deletions: number;
  /** The machine stopped listing files, so the counts are a floor, not the total. */
  truncated: boolean;
}

/** The size of a list of changes. A binary file counts as a file and adds no lines. */
export function changeSize(files: readonly GitReviewFile[]) {
  let additions = 0;
  let deletions = 0;
  for (const file of files) {
    additions += file.additions;
    deletions += file.deletions;
  }
  return { files: files.length, additions, deletions };
}

/**
 * What a chat's header says about its folder: the branch, and how much is uncommitted. Null for a
 * pane that is not a chat, a folder that is not a repository, and until the first read answers, so
 * the header shows nothing rather than a guess. It is read only while the pane's tab is showing,
 * and again every few seconds, so a commit made elsewhere shows up without a press.
 */
/** The change's size in words, for the tooltip and for a screen reader. */
export function describeChange(summary: ChangeSummary) {
  if (summary.truncated) return `More than ${summary.files} files changed`;
  return `${summary.files} ${summary.files === 1 ? "file" : "files"} changed, ${summary.additions} added, ${summary.deletions} removed`;
}

export function useChangeSummary(
  agent: AgentInfo | undefined,
  visible: boolean,
): ChangeSummary | null {
  const review = useGitReview(
    {
      projectId: agent?.projectId ?? "",
      directory: agent?.directory,
      sessionId: agent?.id ?? "",
    },
    "branch",
    !!agent && visible,
    `${agent?.status}:${agent?.turnId ?? ""}`,
  );
  if (!agent || review.phase !== "ready") return null;
  return {
    branch: review.state?.branch ?? null,
    ...changeSize(review.files),
    truncated: review.truncated,
  };
}

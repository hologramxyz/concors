import type { GitState } from "@concors/protocol";

/**
 * What the Changes panel's one button does next: commit what is uncommitted, then push what is not
 * on the remote, then create the pull request, then show it. `off` says why there is nothing to do.
 */
export type NextStep =
  | { kind: "commit" }
  | { kind: "push" }
  | { kind: "create-pull-request" }
  | { kind: "pull-request"; number: number }
  | { kind: "off"; label: "Commit" | "Push" | "Create pull request" };

export function nextStep(state: GitState | null, pullRequest: { number: number } | null): NextStep {
  if (!state) return { kind: "off", label: "Commit" };
  // An unfinished merge or rebase is the agent's or the person's to finish first.
  if (state.conflicted || state.operation) return { kind: "off", label: "Commit" };
  if (state.uncommitted > 0) return { kind: "commit" };
  if (!state.branch) return { kind: "off", label: "Commit" };
  // A branch with no upstream that is its own base (a first commit, an empty remote) is ahead of
  // nothing and still has never been pushed.
  const unpushed = state.upstream
    ? state.upstream.ahead > 0
    : state.aheadOfBase > 0 ||
      (!!state.head && (!state.baseBranch || state.baseBranch === state.branch));
  if (unpushed) return state.remote ? { kind: "push" } : { kind: "off", label: "Push" };
  if (pullRequest) return { kind: "pull-request", number: pullRequest.number };
  if (state.upstream && state.aheadOfBase > 0 && state.branch !== state.baseBranch)
    return state.gitHub
      ? { kind: "create-pull-request" }
      : { kind: "off", label: "Create pull request" };
  return { kind: "off", label: "Commit" };
}

export const stepLabel = (step: NextStep) =>
  step.kind === "commit"
    ? "Commit"
    : step.kind === "push"
      ? "Push"
      : step.kind === "create-pull-request"
        ? "Create pull request"
        : step.kind === "pull-request"
          ? `#${step.number} Open`
          : step.label;

/** A commit message's first line as the pull request's title, and the rest as its description. */
export function pullRequestDraft(message: string) {
  const [title = "", ...rest] = message.trim().split("\n");
  return { title: title.trim().slice(0, 256), body: rest.join("\n").trim() };
}

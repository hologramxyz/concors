import type { GitReviewScope } from "@concors/protocol";

/**
 * A commit of chosen files names the review they were chosen in, which is how the machine knows a
 * chosen row's old name: the pane names only the rows themselves. Anything else goes as it is.
 */
export function inReview<T extends { kind: string }>(
  operation: T,
  review: { scope: GitReviewScope; sessionId: string },
): T {
  if (operation.kind !== "commit" || !("paths" in operation)) return operation;
  return { ...operation, scope: review.scope, sessionId: review.sessionId };
}

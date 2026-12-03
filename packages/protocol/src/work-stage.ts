/**
 * The four stages a person sorts chats by, said the same way wherever a chat is summed up:
 * Overview's groups and a direct message's chat cards. Each place decides when a chat needs
 * someone or is still working from what it knows; once it has finished, this one rule says
 * whether it waits on a review.
 */
export const WORK_STAGES = ["Needs you", "Working", "Ready for review", "Done"] as const;
export type WorkStage = (typeof WORK_STAGES)[number];

/**
 * A finished chat is ready for review while it leaves changed files that are not committed yet,
 * and done once there are none (committed, merged, discarded, or never any).
 */
export function finishedStage(filesChanged: number): "Ready for review" | "Done" {
  return Number.isFinite(filesChanged) && filesChanged > 0 ? "Ready for review" : "Done";
}

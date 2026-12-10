import type { AgentPending } from "@concors/protocol";

/**
 * A question's choices as buttons, answered where they sit, as an approval's Allow once and
 * Decline are: only for a request that asks one question with a few choices and wants exactly one
 * of them, so a single press is a whole answer. Anything else (several questions, several choices
 * at once, words of the person's own) has no quick answer and returns null.
 */
export function quickAnswers(pending: AgentPending) {
  if (pending.kind !== "questions" || pending.questions.length !== 1) return null;
  const [question] = pending.questions;
  const options = question?.options ?? [];
  // Up to three short choices, so they sit on a row or a card's footer without crowding it.
  if (!question || question.multiSelect || options.length < 1 || options.length > 3) return null;
  if (options.some((option) => option.label.length > 24)) return null;
  return { question, options };
}

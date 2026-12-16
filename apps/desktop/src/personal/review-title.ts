import { approvalDetails } from "@/agents/approval-details";
import { taskSummary, type PersonalTask } from "./work";

export function reviewTitle({ agent }: PersonalTask) {
  const pending = agent.pending[0];
  if (pending?.kind === "questions") {
    const first = pending.questions[0];
    if (first && !first.isSecret) {
      const { sentence, rest } = questionSentence(first.question);
      const count = pending.questions.length - 1;
      return {
        title: count
          ? `${sentence} and ${count} more ${count === 1 ? "question" : "questions"}`
          : sentence,
        rest,
      };
    }
    return { title: pending.title, rest: "" };
  }
  if (
    pending?.kind === "approval" &&
    !pending.plan &&
    (!pending.approvalKind || pending.approvalKind === "tool")
  ) {
    const kind = approvalDetails(pending)?.view.kind;
    const title =
      kind === "write"
        ? "Wants to save a new file"
        : kind === "edit"
          ? "Wants to edit a file"
          : kind === "command"
            ? "Wants to run a command"
            : kind === "input"
              ? "Wants to use a tool"
              : "Wants your OK to carry on";
    return { title, rest: "" };
  }
  return { title: taskSummary(agent) || pending?.title || "Check the chat", rest: "" };
}

/** A question's text as its question sentence (the first ending in "?") and the rest of it. */
export function questionSentence(text: string): { sentence: string; rest: string } {
  const flat = text.replace(/\s+/g, " ").trim();
  const sentences = (flat.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [flat]).map((part) =>
    part.trim(),
  );
  const index = sentences.findIndex((part) => part.endsWith("?"));
  if (index < 0) return { sentence: flat, rest: "" };
  return {
    sentence: sentences[index] ?? flat,
    rest: sentences.filter((_, at) => at !== index).join(" "),
  };
}

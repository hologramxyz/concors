import { questionSentence } from "./brief";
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

import {
  quickChoices,
  type AgentAnswered,
  type AgentInfo,
  type AgentPending,
} from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";

/**
 * What a bot's task card can do with a request from a chat the bot started. The card answers only
 * what Tasks answers: allow once or decline, and a plain question. A plan, a sign-in, a secret and
 * a choice that lasts beyond the request are read and answered in the chat itself. This module
 * decides; job-request.tsx draws.
 */
export type RequestKind = "approval" | "question" | "chat";

export function requestKind(pending: AgentPending): RequestKind {
  if (pending.kind === "approval") return quickChoices(pending) ? "approval" : "chat";
  return pending.kind === "questions" &&
    !pending.elicitation &&
    pending.questions.length > 0 &&
    !pending.questions.some((q) => q.isSecret)
    ? "question"
    : "chat";
}

/** The request's one line: as the chat's own card asks it, or what the chat has for the person. */
export function requestTitle(pending: AgentPending, asker: string): string {
  if (pending.approvalKind === "plan" || pending.plan !== undefined)
    return `${asker} has a plan to review`;
  if (pending.elicitation?.url) return `${asker} needs you to sign in`;
  if (pending.kind === "approval")
    return pending.title === "Allow command execution?"
      ? `Allow ${asker} to run this command?`
      : pending.title;
  if (requestKind(pending) === "chat") return `${asker} needs an answer in the chat`;
  return pending.questions[0]?.question.trim() || pending.title;
}

/** The command an approval is for, when it is one. */
export function requestCommand(pending: AgentPending) {
  if (pending.kind !== "approval") return undefined;
  const view = approvalDetails(pending)?.view;
  return view?.kind === "command" && view.command?.trim() ? view : undefined;
}

/** A waiting request that is not the open one: named by its chat, in a line. */
export function waitingLine(pending: AgentPending): string {
  if (requestCommand(pending)) return "wants to run";
  if (pending.approvalKind === "plan" || pending.plan !== undefined) return "has a plan to review";
  return pending.kind === "approval" ? "needs an approval" : "has a question";
}

/** What was answered, in the past tense: "allowed once", "declined", "answered". */
export function answerVerb(answer: Pick<AgentAnswered, "decision" | "label">): string {
  if (answer.decision === "decline") return "declined";
  if (answer.decision === "cancel") return "cancelled the turn";
  if (!answer.decision) return "answered";
  const lasting = /^allow\s+(.+)$/i.exec(answer.label?.trim() ?? "");
  return lasting ? `allowed ${lasting[1]?.toLowerCase()}` : "allowed once";
}

// The machine knows which surface answered, not which device, so the place never names a device.
const PLACES = { tasks: "in Tasks", chat: "in the coding chat", bot: "in the bot’s chat" };

/**
 * The line a settled request folds to. Answered on this card it says "You allowed once"; answered
 * anywhere else it says what and where, and `late` is an answer pressed here after that, which was
 * not sent.
 */
export function settledLine(answer: AgentAnswered, here: boolean, late = false) {
  const verb = answerVerb(answer);
  const capital = verb.charAt(0).toUpperCase() + verb.slice(1);
  return {
    text: here ? `You ${verb}` : late ? `Already ${verb}` : capital,
    // An old daemon's answer has no place, and one given on this card needs none.
    place: here || !answer.surface ? "" : PLACES[answer.surface],
  };
}

/** The latest answer to a request of these chats since the task began, and the chat it was in. */
export function latestAnswer(chats: readonly AgentInfo[], since: string) {
  let latest: { answer: AgentAnswered; chat: AgentInfo } | undefined;
  for (const chat of chats)
    for (const answer of chat.answered ?? [])
      if (answer.at >= since && (!latest || answer.at > latest.answer.at))
        latest = { answer, chat };
  return latest;
}

/** Why an answer did not arrive, and that nothing was approved: the person tries again. */
export function notSent(message: string | undefined, offline: boolean): string {
  const reason = offline
    ? "The computer running this chat is offline."
    : (message?.trim().replace(/[.!]+$/, "") ?? "");
  return reason ? `Not sent. ${reason.replace(/\.$/, "")}. Try again.` : "Not sent. Try again.";
}

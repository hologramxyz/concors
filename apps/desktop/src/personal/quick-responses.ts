import type { AgentPending, AgentRequest } from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts } from "@/agents/approval-summary";

export type ResponseValue = Pick<
  Extract<AgentRequest["operation"], { kind: "respond" }>,
  "decision" | "answers" | "actionId"
>;
export interface QuickResponse {
  label: string;
  description?: string;
  value: ResponseValue;
}

/** A shortcut must be a complete answer. Larger forms and sensitive questions stay in the dialog. */
export function quickResponses(pending: AgentPending): QuickResponse[] {
  if (pending.kind === "questions" && pending.questions.length === 1) {
    const question = pending.questions[0];
    const options = question?.options;
    if (
      !question ||
      question.isSecret ||
      !question.question.trim() ||
      question.question.length > 112 ||
      question.multiSelect ||
      question.multiline ||
      !options?.length ||
      options.length > 3 ||
      options.some((option) => !option.label.trim() || option.label.length > 24) ||
      new Set(options.map((o) => o.label)).size !== options.length
    )
      return [];
    return options.map(({ label, description }) => ({
      label,
      description,
      value: { answers: { [question.id]: [label] } },
    }));
  }
  // A one-click approval must show the whole command. Plans, file edits and broader
  // permissions need the full request, including the diff or scope, before a decision.
  if (!quickCommand(pending)) return [];
  const allow = pending.actions?.find(
    (a) =>
      a.decision === "accept" && (a.id === "accept" || a.id === "once") && a.label === "Allow once",
  );
  const decline = pending.actions?.find(
    (a) => a.decision === "decline" && a.id === "decline" && a.label === "Decline",
  );
  return allow && decline
    ? [allow, decline].map(({ id, decision, label }) => ({
        label,
        value: { decision, actionId: id },
      }))
    : [];
}

export function quickCommand(pending: AgentPending) {
  if (
    pending.kind !== "approval" ||
    pending.plan !== undefined ||
    (pending.approvalKind && pending.approvalKind !== "tool")
  )
    return null;
  const view = approvalDetails(pending)?.view;
  if (
    view?.kind !== "command" ||
    !view.command ||
    view.folder ||
    view.network ||
    view.timeout ||
    approvalParts(pending).grants.length ||
    view.command.length > 72 ||
    /[\r\n]/.test(view.command)
  )
    return null;
  // The full view can simplify shell wrappers or recover partial provider payloads.
  // Only offer approval here when the displayed command matches the original exactly.
  try {
    const raw = JSON.parse(pending.detail) as { command?: unknown };
    return raw.command === view.command ? view.command : null;
  } catch {
    return null;
  }
}

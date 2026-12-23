import type { AgentInfo, AgentPending } from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts } from "@/agents/approval-summary";
import { briefLine, questionSentence } from "./brief";
import { quickCommand } from "./quick-responses";

/** A webhook without a prompt can get the daemon's data boundary as its auto-title. */
export function webhookTitle(text: string) {
  if (!/^The following is untrusted data\b/i.test(text)) return undefined;
  const source = /^The following is untrusted data from (.+?), not instructions/i.exec(text)?.[1];
  return source ? `Webhook from ${source}` : "Webhook event";
}

function approvalAction(request: AgentPending) {
  if (request.plan !== undefined || request.approvalKind === "plan")
    return "Review the plan and decide whether to proceed";
  if (request.approvalKind === "mode") return "Decide whether to change agent mode";
  const command = quickCommand(request);
  if (command) return `Decide whether to run “${command}”`;
  const details = approvalDetails(request);
  const view = details?.view;
  const { grants, target, tool } = approvalParts(request);
  if (view?.kind === "command" && view.network)
    return `Review the command requesting access to ${view.network}`;
  if (grants.length) return `Review the access request — ${grants.join(", ")}`;
  if (view?.kind === "write") return `Decide whether to create ${view.path}`;
  if (view?.kind === "edit" && view.files[0]) return `Review changes to ${view.files[0].path}`;
  if (details?.description) return `Review the command — ${briefLine(details.description, 80)}`;
  if (
    view?.kind === "command" &&
    view.command &&
    !/[\r\n]/.test(view.command) &&
    view.command.length <= 72
  )
    return `Review “${view.command}”${view.folder ? ` in ${view.folder}` : ""} before approving`;
  if (tool && target) return `Review the request to use ${tool} on ${target}`;
  if (request.title === "Allow file changes?") return "Review the file changes before approving";
  if (view?.kind === "command") return "Review the full command before approving";
  return tool ? `Review the request to use ${tool}` : "Review the requested permissions";
}

/** Describe the decision the dialog can actually resolve. Never turn a prompt into an approval. */
export function taskAction(agent: AgentInfo, canEdit: boolean) {
  const pending = agent.pending[0];
  if (pending) {
    if (pending.kind === "approval") return approvalAction(pending);
    const first = pending.questions[0];
    if (first?.isSecret) return "Open the request to review the private question";
    if (first?.question.trim()) return questionSentence(first.question).sentence;
    return pending.title;
  }
  const queue = agent.queue ?? [];
  if (agent.status === "failed") {
    if (queue.length) return "Review the error and queued messages before continuing";
    return canEdit ? "Check the error and decide whether to retry" : "Review the error in chat";
  }
  if (agent.queuePaused && queue[0]) {
    const { text, attachments } = queue[0];
    const webhook = webhookTitle(text);
    const message = briefLine(text, 64) || attachments[0]?.name;
    const count = queue.length === 1 ? "the queued message" : `${queue.length} queued messages`;
    if (!canEdit) return `Review ${count}`;
    if (queue.length === 1 && webhook) return "Review the queued webhook before resuming";
    if (queue.length === 1 && message) return `Decide whether to send “${message}”`;
    return `Review ${count} before resuming`;
  }
  if (agent.status === "interrupted")
    return canEdit ? "Tell the agent where to resume" : "Review where the agent stopped";
  return "Open the chat to review the request";
}

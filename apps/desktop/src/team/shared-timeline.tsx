import { ChevronRight, Eye, Globe, Pencil, Terminal, Wrench } from "lucide-react";
import type { ChatShare, ChatSnapshot } from "@concors/api-client";
import { AgentLoadingIcon } from "@/agents/activity";
import { ChatMessage } from "@/agents/chat-message";
import { ShareDestination } from "./share-destination";
import type { Sharing } from "./share-types";

type Step = NonNullable<ChatSnapshot["activity"]>[number];

const tools = {
  read: [Eye, "Read"],
  edit: [Pencil, "Edit"],
  files: [Eye, "Files"],
  search: [Globe, "Search"],
  shell: [Terminal, "Shell"],
  sub_agent: [Wrench, "Sub-agent"],
  mcp: [Wrench, "MCP tool"],
  tool: [Wrench, "Tool"],
} as const;

function ToolCalls({ steps }: { steps: Step[] }) {
  const running = steps.filter((s) => s.status === "running").length;
  const failed = steps.filter((s) => s.status === "failed").length;
  return (
    <details
      className="group/calls text-xs text-fg-secondary"
      open={steps.length <= 3 || !!running}
    >
      <summary className="flex cursor-pointer list-none items-center gap-ds-2 py-ds-1 hover:text-fg-primary [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-ds-icon-xs group-open/calls:rotate-90" />
        {steps.length} {steps.length === 1 ? "tool call" : "tool calls"}
        {running > 0 && <span>· {running} running</span>}
        {failed > 0 && <span className="text-destructive">· {failed} failed</span>}
      </summary>
      <ul className="ml-ds-4 grid gap-ds-1 py-ds-1">
        {steps.map((step, i) => {
          const [Icon, label] = tools[step.kind];
          return (
            <li key={i} className="flex items-center gap-ds-2">
              {step.status === "running" ? (
                <AgentLoadingIcon className="size-ds-icon-xs" />
              ) : (
                <Icon aria-hidden className="size-ds-icon-xs" />
              )}
              <span>
                {label}
                {step.fileCount
                  ? " · " + step.fileCount + (step.fileCount === 1 ? " file" : " files")
                  : ""}
              </span>
              {step.program && <code>{step.program}</code>}
              <span
                className={
                  "ml-auto capitalize" + (step.status === "failed" ? " text-destructive" : "")
                }
              >
                {step.status}
                {step.exitCode != null ? " · exit " + step.exitCode : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Steps are positioned between messages. Only the message prefix goes into a
 * fork, never a tool command or an ability to continue the host's session. */
export function SharedTimeline({
  sharing,
  share,
  snapshot,
}: {
  sharing: Sharing;
  share: ChatShare;
  snapshot: ChatSnapshot;
}) {
  const { turns, activity } = snapshot;
  const groups = new Map<number, Step[]>();
  for (const step of activity ?? []) {
    const group = groups.get(step.after);
    if (group) group.push(step);
    else groups.set(step.after, [step]);
  }
  const rows = [];
  for (let i = 0; i <= turns.length; i++) {
    const steps = groups.get(i);
    if (steps) rows.push(<ToolCalls key={"calls:" + i} steps={steps} />);
    const turn = turns[i];
    if (turn)
      rows.push(
        <ChatMessage
          key={i}
          text={turn.text}
          kind={turn.role}
          copy={turn.role === "assistant"}
          actions={
            turn.role === "assistant" &&
            sharing.fork && (
              <ShareDestination
                sharing={sharing}
                source={{ kind: "fork", share, turns, through: i + 1 }}
              />
            )
          }
        />,
      );
  }
  return <>{rows}</>;
}

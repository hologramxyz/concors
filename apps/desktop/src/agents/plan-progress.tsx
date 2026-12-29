// DOM adaptation of Paseo composer/task-list and plan-card; Apache-2.0.
// Copyright (c) 2025-present Mohamed Boudra. See third-party/paseo-LICENSE.
import { Check, ChevronDown, Circle, CircleDot, ListTodo } from "lucide-react";
import type { AgentItem } from "@concors/protocol";
import { BrailleSpinner } from "./activity";
import { AgentMarkdown, CopyButton } from "./markdown";
import { Details } from "@/components/ui/details";
export function PlanProgress({
  item,
  compact = false,
  docked = false,
  animate = false,
  open,
  onOpenChange,
}: {
  item: AgentItem;
  compact?: boolean;
  docked?: boolean;
  animate?: boolean;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
}) {
  const steps = item.presentation?.steps ?? [];
  if (!steps.length && !item.text.trim()) return null;
  const completed = steps.filter((s) => s.status === "completed").length;
  const current = docked ? steps.find((s) => s.status === "inProgress") : undefined;
  return (
    <Details
      defaultOpen={open ?? !compact}
      onOpenChange={onOpenChange}
      aria-label={compact || docked ? "Agent tasks" : "Agent plan"}
      data-panel
      // Docked on a desktop, the tasks sit on the dock's surface instead of a card of their own.
      className={`group/plan ${
        docked && !compact
          ? ""
          : `rounded-xl border bg-muted/50 ${docked ? "" : compact ? "mb-2" : "my-4"}`
      }`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm">
        <ListTodo className="size-ds-icon-sm shrink-0" />
        <span className={docked ? "shrink-0" : "flex-1"}>
          {steps.length ? `${completed} of ${steps.length} tasks` : "Plan"}
        </span>
        {docked && (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground group-data-expanded/plan:invisible">
            {current?.activeForm ?? current?.step}
          </span>
        )}
        {["failed", "interrupted"].includes(item.status) && (
          <span className="text-xs text-muted-foreground">{item.status}</span>
        )}
        <ChevronDown className="size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded/plan:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div
        className={`chat-scroll space-y-3 overflow-auto border-t px-4 py-3 ${docked ? "max-h-[min(10rem,20cqh)]" : "max-h-80"}`}
      >
        {steps.length ? (
          <ol className="space-y-2.5">
            {steps.map((step, i) => (
              <li
                key={step.id ?? i}
                data-step-status={step.status}
                aria-current={docked && step.status === "inProgress" ? "step" : undefined}
                className="flex items-start gap-2 text-sm leading-relaxed"
              >
                {step.status === "completed" ? (
                  <Check
                    aria-label="Completed"
                    className="mt-0.5 size-ds-icon-sm shrink-0 text-status-success-mark"
                  />
                ) : step.status === "inProgress" && animate ? (
                  <BrailleSpinner />
                ) : step.status === "inProgress" && docked ? (
                  <CircleDot
                    aria-label="In progress"
                    className="mt-0.5 size-ds-icon-sm shrink-0 text-fg-secondary"
                  />
                ) : (
                  <Circle
                    aria-label={step.status === "inProgress" ? "In progress" : "Pending"}
                    className="mt-0.5 size-ds-icon-sm shrink-0 text-fg-secondary"
                  />
                )}
                <span
                  className={
                    step.status === "completed"
                      ? "min-w-0 break-words text-muted-foreground"
                      : "min-w-0 break-words"
                  }
                >
                  {step.status === "inProgress" && (docked || item.status === "running")
                    ? (step.activeForm ?? step.step)
                    : step.step}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <AgentMarkdown>{item.text}</AgentMarkdown>
        )}
        {!docked && (
          <div className="flex justify-end">
            <CopyButton
              label="Copy plan"
              text={
                steps.length
                  ? steps
                      .map((s) => `- [${s.status === "completed" ? "x" : " "}] ${s.step}`)
                      .join("\n")
                  : item.text
              }
            />
          </div>
        )}
      </div>
    </Details>
  );
}

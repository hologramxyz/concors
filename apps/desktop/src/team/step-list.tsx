import { Check } from "lucide-react";
import { cn } from "cn";
import { StatusMark } from "@/components/ui/status-mark";

/** Progress through something the person waits on: a tick once done, a mark on the current step. */
export function StepList({
  label,
  steps,
}: {
  label: string;
  steps: { label: string; status: "done" | "working" | "pending" }[];
}) {
  return (
    <ol aria-label={label} className="grid gap-ds-2 text-ui">
      {steps.map((step, index) => (
        <li
          key={index}
          data-status={step.status}
          className={cn(
            "flex items-center gap-ds-2",
            step.status === "pending" && "text-fg-secondary",
          )}
        >
          <span className="grid size-ds-4 shrink-0 place-items-center">
            {step.status === "done" ? (
              <Check aria-label="Done" className="size-ds-icon-sm" />
            ) : step.status === "working" ? (
              <StatusMark status="working" label="Waiting" />
            ) : null}
          </span>
          {step.label}
        </li>
      ))}
    </ol>
  );
}

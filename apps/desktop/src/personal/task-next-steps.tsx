import { useId } from "react";
import type { SupervisorBrief } from "@concors/protocol";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";

export function TaskNextSteps({
  steps,
  recommended,
  disabled,
  onSend,
}: {
  steps: NonNullable<SupervisorBrief["nextSteps"]>;
  recommended: string | undefined;
  disabled: boolean;
  onSend: (reply: string) => void;
}) {
  const prefix = useId();
  return (
    <div
      role="group"
      aria-label="Next steps"
      className="grid gap-ds-3 border-t border-border-default pt-ds-3"
    >
      {steps.map(({ id, label, reply }) => (
        <div key={id} className="grid min-w-0 justify-items-start gap-ds-1">
          <p
            id={prefix + id}
            className="selectable text-ui wrap-anywhere whitespace-pre-wrap text-fg-secondary"
          >
            {reply}
          </p>
          <Button
            type="button"
            aria-describedby={prefix + id}
            variant={steps.length === 1 || id === recommended ? "default" : "outline"}
            disabled={disabled}
            title="Send this reply to the agent"
            onClick={() => onSend(reply)}
          >
            <ArrowUp />
            <span className="truncate">{label}</span>
          </Button>
        </div>
      ))}
    </div>
  );
}

import { useId } from "react";
import type { SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { letteredOptionRow, OptionLetter } from "@/components/ui/lettered-option";
import { optionCard } from "@/components/ui/option-card";

export function TaskNextSteps({
  steps,
  recommended,
  selected,
  onSelect,
  onOther,
  canEdit,
}: {
  steps: NonNullable<SupervisorBrief["nextSteps"]>;
  recommended: string | undefined;
  selected: string | undefined;
  onSelect: (id: string) => void;
  onOther: () => void;
  canEdit: boolean;
}) {
  const name = useId();
  return (
    <div className="grid gap-ds-2">
      <div role="radiogroup" aria-label="Next steps" className="grid gap-ds-2">
        {steps.map(({ id, label, reply }, index) => (
          <label
            key={id}
            className={cn(
              letteredOptionRow,
              optionCard(id === selected),
              "has-[:focus-visible]:border-focus",
            )}
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              checked={id === selected}
              disabled={!canEdit}
              onChange={() => onSelect(id)}
            />
            <OptionLetter index={index} selected={id === selected} />
            <span className="min-w-0 flex-1">
              <span className="block text-ui font-medium wrap-anywhere text-fg-primary">
                {label}
                {id === recommended && (
                  <span className="ml-ds-2 text-xs font-normal text-fg-secondary">Recommended</span>
                )}
              </span>
              <span className="block text-xs wrap-anywhere whitespace-pre-wrap text-fg-secondary">
                {reply}
              </span>
            </span>
          </label>
        ))}
      </div>
      <button
        type="button"
        className={cn(letteredOptionRow, optionCard(false))}
        disabled={!canEdit}
        onClick={onOther}
      >
        <OptionLetter index={steps.length} selected={false} />
        <span className="text-ui font-medium text-fg-primary">Something else</span>
      </button>
    </div>
  );
}

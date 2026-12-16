import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface PageOption {
  value: string;
  label: string;
  icon: ReactNode;
  description?: string;
  count?: number;
}

/** Keep the current selection in the header, even when the list of workspaces grows. */
export function PageMenu({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: PageOption[];
  onChange: (value: string) => void;
}) {
  const current = options.find((option) => option.value === value);
  if (!current || options.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="md"
          className="max-w-56 min-w-0 shrink"
          aria-label={[label + ": " + current.label, current.description]
            .filter(Boolean)
            .join(", ")}
          title={[current.label, current.description].filter(Boolean).join("\n")}
          data-tauri-drag-region="false"
        >
          <span className="flex shrink-0 text-fg-secondary [&_svg]:size-ds-icon-sm">
            {current.icon}
          </span>
          <span className="min-w-0 truncate">{current.label}</span>
          {current.description && (
            <span className="min-w-0 truncate text-fg-secondary">{current.description}</span>
          )}
          <ChevronDown className="size-ds-icon-xs text-fg-secondary" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={label}
        className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-72 max-w-[calc(100vw-1rem)]"
      >
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              textValue={option.label}
              title={option.label}
              className="gap-ds-2 py-ds-2 pr-ds-8 pl-ds-2 text-ui"
            >
              <span className="flex h-ds-5 shrink-0 items-center self-start text-fg-secondary [&_svg]:size-ds-icon-sm">
                {option.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{option.label}</span>
                {option.description && (
                  <span className="block text-xs text-fg-secondary">{option.description}</span>
                )}
              </span>
              {option.count !== undefined && (
                <span className="text-xs text-fg-secondary tabular-nums">{option.count}</span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

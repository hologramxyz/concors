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
          size="sm"
          className="min-w-0 max-w-56 shrink"
          aria-label={label + ": " + current.label}
          title={current.label}
          data-tauri-drag-region="false"
        >
          {current.icon}
          <span className="min-w-0 truncate">{current.label}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={label}
        className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-64 max-w-[calc(100vw-1rem)]"
      >
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              textValue={option.label}
              title={option.label}
              className="gap-2 px-2 py-2 pr-8 text-ui"
            >
              {option.icon}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{option.label}</span>
                {option.description && (
                  <span className="block text-xs text-muted-foreground">{option.description}</span>
                )}
              </span>
              {option.count !== undefined && (
                <span className="text-xs text-muted-foreground tabular-nums">{option.count}</span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

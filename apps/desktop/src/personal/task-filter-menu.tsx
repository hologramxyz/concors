import { GitBranch, ChevronDown, Folder, ListFilter } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MachineIcon } from "@/machines/machine-icon";
import { ALL_TASKS, type FilterOption } from "./task-filter";

const sections = [
  { kind: "machine", heading: "Machines" },
  { kind: "repository", heading: "Repositories" },
  { kind: "project", heading: "Projects" },
] as const;

/** One button for every way to narrow the tasks: pick a machine, a repository or a project. */
export function TaskFilterMenu({
  options,
  filter,
  onFilter,
  machineIcon,
}: {
  options: readonly FilterOption[];
  /** An option's value, or `ALL_TASKS`. */
  filter: string;
  onFilter: (filter: string) => void;
  machineIcon?: (machine: string) => string | null | undefined;
}) {
  const shown = options.find((option) => option.value === filter);
  const name = shown?.label ?? "All tasks";
  const detail = shown?.detail;
  const nameRef = useRef<HTMLSpanElement>(null);
  const detailRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  useLayoutEffect(() => {
    const labels = [nameRef.current, detailRef.current].filter((node) => node !== null);
    const check = () => setTruncated(labels.some((node) => node.scrollWidth > node.clientWidth));
    check();
    const observer = new ResizeObserver(check);
    labels.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [name, detail]);
  const icon = (option: FilterOption | undefined): ReactNode => {
    if (option?.kind === "machine")
      return (
        <MachineIcon
          local={option.machine === "local"}
          icon={option.machine && machineIcon?.(option.machine)}
          className="size-ds-icon-sm"
        />
      );
    if (option?.kind === "repository") return <GitBranch aria-hidden="true" />;
    if (option?.kind === "project") return <Folder aria-hidden="true" />;
    return <ListFilter aria-hidden="true" />;
  };
  const choose = (value: string) => {
    onFilter(value);
    setMenuOpen(false);
  };

  return (
    <div data-tauri-drag-region="false" className="flex max-w-[48ch] min-w-0 items-center">
      <Popover
        open={menuOpen}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (next) setTooltipOpen(false);
        }}
      >
        <Tooltip
          open={truncated && !menuOpen && tooltipOpen}
          onOpenChange={setTooltipOpen}
          delayDuration={600}
        >
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button variant="outline" size="lg" className="min-w-0 shrink rounded-ds-sm">
                <span className="sr-only">Tasks shown: </span>
                {icon(shown)}
                <span className="grid min-w-0 auto-cols-fr grid-flow-col grid-cols-[minmax(0,max-content)] items-baseline gap-ds-2">
                  <span ref={nameRef} className="min-w-0 truncate">
                    {name}
                  </span>
                  {detail && (
                    <span ref={detailRef} className="min-w-0 truncate text-xs text-fg-secondary">
                      {detail}
                    </span>
                  )}
                </span>
                <ChevronDown aria-hidden="true" className="text-fg-secondary" />
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="wrap-anywhere">
            {detail ? `${name}, ${detail}` : name}
          </TooltipContent>
        </Tooltip>
        <PopoverContent
          align="end"
          sideOffset={4}
          aria-label="Filter tasks"
          className="w-96 max-w-[calc(100vw-1rem)] p-ds-2"
        >
          {/* Opens on the current choice, so Enter keeps it and the arrows move from there. */}
          <Command
            label="Filter tasks"
            defaultValue={filter}
            // By the words on screen only: a value is an ID, which would match stray letters.
            filter={(_value, search, words) =>
              words?.join(" ").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
            }
            className="bg-transparent"
          >
            <CommandInput aria-label="Find a machine, repository or project" placeholder="Find" />
            <CommandList className="max-h-[min(24rem,calc(var(--radix-popover-content-available-height)-5rem))]">
              <CommandEmpty title="No matches" />
              <CommandGroup>
                <CommandItem
                  value={ALL_TASKS}
                  keywords={["All tasks"]}
                  data-checked={!shown}
                  aria-checked={!shown}
                  onSelect={() => choose(ALL_TASKS)}
                >
                  All tasks
                </CommandItem>
              </CommandGroup>
              {sections.map(({ kind, heading }) => {
                const listed = options.filter((option) => option.kind === kind);
                return (
                  listed.length > 0 && (
                    <CommandGroup key={kind} heading={heading}>
                      {listed.map((option) => (
                        <CommandItem
                          key={option.value}
                          value={option.value}
                          keywords={[option.label, option.detail ?? ""]}
                          data-checked={option === shown}
                          aria-checked={option === shown}
                          onSelect={() => choose(option.value)}
                          className="flex-nowrap gap-ds-2"
                        >
                          {icon(option)}
                          <span className="flex min-w-0 flex-1 items-baseline gap-ds-2">
                            <span className="min-w-0 truncate" title={option.label}>
                              {option.label}
                            </span>
                            {option.detail && (
                              <span className="min-w-0 shrink-[2] truncate text-xs text-fg-secondary">
                                {option.detail}
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-fg-secondary tabular-nums">
                            {option.count}
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

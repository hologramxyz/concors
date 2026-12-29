import {
  Bot,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Folder,
  GitBranch,
  ListFilter,
  Monitor,
} from "lucide-react";
import { useState } from "react";
import { Command as CommandPrimitive } from "cmdk";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { allValues, fields, type Field, type useTaskFilters } from "./task-view";

const fieldIcons = {
  Project: Folder,
  Repository: GitBranch,
  Status: CircleDashed,
  Agent: Bot,
  Machine: Monitor,
};
export function TaskFieldIcon({ field }: { field: Field }) {
  const Icon = fieldIcons[field];
  return <Icon className="size-ds-icon-sm text-fg-secondary" />;
}
const resetLabels = {
  Project: "All projects",
  Repository: "All repositories",
  Status: "All statuses",
  Agent: "All agents",
  Machine: "All machines",
};
type Props = ReturnType<typeof useTaskFilters>;

export function ActiveFilters(props: Props) {
  const active = fields.filter((field) => props.filters[field] !== allValues);
  if (!active.length) return null;
  return (
    <div data-tauri-drag-region="false" className="flex min-w-0 items-center gap-ds-2 sm:ml-ds-2">
      <TaskFilter {...props} chip={active[0]} />
      {active.length > 1 && (
        <span className="shrink-0 text-xs text-fg-secondary">+{active.length - 1}</span>
      )}
    </div>
  );
}

export function TaskFilter({
  filters,
  choices,
  change,
  clear,
  chip,
}: Props & { chip?: Field | undefined }) {
  const [open, setOpen] = useState(false);
  const [field, setField] = useState(chip);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = (label: string) => label.toLowerCase().includes(query);
  const active = fields.some((key) => filters[key] !== allValues);
  const selected = (key: Field) => choices[key].find((item) => item.id === filters[key]);
  const current = chip && selected(chip);
  const detail =
    chip &&
    current &&
    choices[chip].some((option) => option.name === current.name && option.id !== current.id)
      ? (current.machine ?? current.owner)
      : undefined;
  const Icon = chip ? fieldIcons[chip] : ListFilter;
  const label = current ? [current.name, detail].filter(Boolean).join(", ") : "Filter tasks";
  const show = (key?: Field) => {
    setField(key);
    setSearch("");
  };
  const choose = (key: Field, id: string) => {
    change(key, id);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) show(chip);
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              size={chip ? "sm" : "icon"}
              variant="outline"
              aria-label={
                chip ? "Change " + chip.toLowerCase() + " filter, " + label : "Filter tasks"
              }
              className={
                chip
                  ? "max-w-[48ch] min-w-0 shrink gap-ds-2 border-border-default px-ds-3 text-xs"
                  : "mobile-hit-area border-border-default text-fg-secondary hover:text-fg-primary aria-expanded:text-fg-primary"
              }
            >
              <Icon />
              {current && (
                <span className="grid min-w-0 auto-cols-fr grid-flow-col grid-cols-[minmax(0,max-content)] items-baseline gap-ds-2">
                  <span className="truncate">{current.name}</span>
                  {detail && <span className="truncate text-fg-secondary">{detail}</span>}
                </span>
              )}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="wrap-anywhere">
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        align={chip ? "start" : "end"}
        aria-label="Filter tasks"
        collisionPadding={12}
        sideOffset={16}
        className="flex max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) flex-col overflow-hidden p-0!"
      >
        <Command
          key={field ?? "root"}
          label="Task filters"
          loop
          shouldFilter={false}
          className="flex-auto bg-transparent"
        >
          <div className="flex items-center gap-ds-1 border-b border-border-default px-ds-2">
            {field && (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Back to filters"
                onClick={() => show()}
              >
                <ChevronLeft />
              </Button>
            )}
            <CommandPrimitive.Input
              autoFocus
              value={search}
              onValueChange={setSearch}
              aria-label={field ? "Filter by " + field.toLowerCase() : "Add filter"}
              placeholder={field ? "Find " + field.toLowerCase() + "…" : "Add filter…"}
              className="h-(--ds-size-control-xl) min-w-0 flex-1 bg-transparent px-ds-1 text-sm outline-none placeholder:text-fg-secondary"
            />
          </div>
          <CommandList>
            <CommandEmpty title="No matches" />
            {!field && (
              <CommandGroup>
                {fields
                  .filter((key) => choices[key].length && matches(key))
                  .map((key) => {
                    const FieldIcon = fieldIcons[key];
                    return (
                      <CommandItem
                        key={key}
                        value={key}
                        className="flex-nowrap gap-ds-2"
                        onSelect={() => show(key)}
                      >
                        <FieldIcon className="text-fg-secondary" />
                        {key}
                        <CommandShortcut className="flex min-w-0 items-center gap-ds-2 text-xs">
                          <span className="truncate">{selected(key)?.name}</span>
                          <ChevronRight />
                        </CommandShortcut>
                      </CommandItem>
                    );
                  })}
              </CommandGroup>
            )}
            {(field ? [field] : query ? fields : []).map((key) => {
              const FieldIcon = fieldIcons[key];
              const options = choices[key].filter((item) =>
                matches(item.name + " " + (item.machine ?? item.owner ?? "")),
              );
              if (query && !options.length) return null;
              return (
                <CommandGroup key={key} heading={field ? undefined : key}>
                  {field && !query && (
                    <CommandItem
                      value={key + "-all"}
                      data-checked={filters[key] === allValues}
                      onSelect={() => choose(key, allValues)}
                    >
                      {resetLabels[key]}
                    </CommandItem>
                  )}
                  {options.map((item) => (
                    <CommandItem
                      key={item.id}
                      value={key + ":" + item.id}
                      data-checked={filters[key] === item.id}
                      onSelect={() => choose(key, item.id)}
                      className="flex-nowrap gap-ds-2"
                    >
                      <FieldIcon className="text-fg-secondary" />
                      <span className="min-w-0 wrap-anywhere">{item.name}</span>
                      {(item.owner || (item.machine && choices.Machine.length > 1)) && (
                        <span className="min-w-0 truncate text-xs text-fg-secondary">
                          {item.machine ?? item.owner}
                        </span>
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
        {!field && active && (
          <div className="border-t border-border-default p-ds-1">
            <Button
              variant="ghost"
              className="w-full justify-start"
              onClick={() => {
                clear();
                setOpen(false);
              }}
            >
              Clear filters
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

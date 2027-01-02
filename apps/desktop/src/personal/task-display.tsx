import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  LayoutGrid,
  List,
  SlidersHorizontal,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { groupings, orderings, properties, type useTaskDisplay } from "./task-view";

export function TaskDisplay({ display }: { display: ReturnType<typeof useTaskDisplay> }) {
  const [open, setOpen] = useState(false);
  const { view, setView, reverse, setReverse } = display;
  const mode = (key: typeof view, label: string, icon: ReactNode) => (
    <Button
      variant="outline"
      aria-pressed={view === key}
      className="border-border-default text-fg-secondary aria-pressed:border-border-hover aria-pressed:bg-fill-active aria-pressed:text-fg-primary"
      onClick={() => {
        setView(key);
        setOpen(false);
      }}
    >
      {icon}
      {label}
    </Button>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              size="icon"
              variant="outline"
              aria-label="Display options"
              className="mobile-hit-area border-border-default text-fg-secondary hover:text-fg-primary aria-expanded:text-fg-primary"
            >
              <SlidersHorizontal />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">Display options</TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label="Display options"
        align="end"
        collisionPadding={12}
        sideOffset={16}
        className="max-h-(--radix-popover-content-available-height) w-96 max-w-(--radix-popover-content-available-width) divide-y divide-border-default overflow-y-auto p-0!"
      >
        <div className="grid gap-ds-4 p-ds-4">
          <div role="group" aria-label="Layout" className="grid grid-cols-2 gap-ds-2">
            {mode("list", "List", <List />)}
            {mode("board", "Board", <LayoutGrid />)}
          </div>
          <div className="grid grid-cols-[1fr_auto_50%] items-center gap-y-ds-3 text-sm">
            <span className="col-span-2 text-fg-secondary">Grouping</span>
            <Select
              aria-label="Grouping"
              value={display.group}
              onValueChange={(value) => display.setGroup(value as typeof display.group)}
            >
              {groupings.map((key) => (
                <SelectOption key={key} value={key}>
                  {key}
                </SelectOption>
              ))}
            </Select>
            <span className="text-fg-secondary">Ordering</span>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Reverse order"
              aria-pressed={reverse}
              onClick={() => setReverse(!reverse)}
            >
              {reverse ? <ArrowUpNarrowWide /> : <ArrowDownWideNarrow />}
            </Button>
            <Select
              aria-label="Ordering"
              value={display.order}
              onValueChange={(value) => display.setOrder(value as typeof display.order)}
            >
              {orderings.map((key) => (
                <SelectOption key={key} value={key}>
                  {key}
                </SelectOption>
              ))}
            </Select>
          </div>
        </div>
        <label className="flex cursor-pointer items-center justify-between p-ds-4 text-sm">
          Show empty groups
          <Switch checked={display.empty} onCheckedChange={display.setEmpty} />
        </label>
        <div className="grid gap-ds-3 p-ds-4">
          <span className="text-sm text-fg-secondary">Display properties</span>
          <div className="flex flex-wrap gap-ds-2">
            {properties.map((key) => (
              <Button
                key={key}
                size="md"
                variant="outline"
                aria-pressed={display.shown[key]}
                className="border-border-default text-fg-secondary aria-pressed:border-border-hover aria-pressed:bg-fill-active aria-pressed:text-fg-primary"
                onClick={() => display.toggle(key)}
              >
                {key}
              </Button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

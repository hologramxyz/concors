import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EdgeFade } from "@/components/ui/edge-fade";
import { EmptyState } from "@/components/ui/empty-state";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { matchBots } from "./bot-connect";
import { BotSearch, PrivateMark } from "./bot-directory";
import type { ChatEntry } from "./bot-roster";
import { BotSettingsPaneHost } from "./bot-settings-panel";
import { twoPane, useStacked } from "./two-pane-dialog";

/**
 * Manage bots: every bot on the left, a team's before the person's own, and on the right the
 * settings of the one selected, which are the Bot settings panel's own. It opens over whatever page
 * is showing, in Add a bot's shell, and never opens or starts a bot's chat.
 */
export function ManageBots({
  entries,
  scopeOf,
  onCreate,
  onClose,
}: {
  entries: ChatEntry[];
  /** Which machine or team a bot is on, where its name alone does not say. */
  scopeOf: (entry: ChatEntry) => string;
  onCreate?: (() => void) | undefined;
  onClose: () => void;
}) {
  const { stacked } = useStacked();
  const [query, search] = useState("");
  const [picked, pick] = useState<string>();
  const [customizing, setCustomizing] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // How to leave each sub-view that is open, the one on top last.
  const views = useRef<(() => void)[]>([]);
  const onSubView = useCallback((leave: () => void) => {
    views.current.push(leave);
    return () => {
      views.current = views.current.filter((view) => view !== leave);
    };
  }, []);
  // Each kind keeps the order the Bots list shows it in.
  const matching = matchBots(entries, query).sort((a, b) => Number(a.own) - Number(b.own));
  const selected = matching.find((entry) => entry.key === picked) ?? matching[0];
  // Held from the start, so a bot that moves up the list does not take the settings' place.
  if (!picked && selected) pick(selected.key);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected?.key]);
  // What was open in one bot's settings is not open in another's, nor there again on return.
  if (customizing && customizing !== selected?.key) setCustomizing(null);
  const step = (by: number) => {
    const at = matching.findIndex((entry) => entry === selected);
    const next = matching[at + by];
    if (!next) return;
    pick(next.key);
    // From the search field the focus stays there, to go on typing.
    if (list.current?.contains(document.activeElement))
      list.current.querySelectorAll<HTMLElement>('[role="option"]')[at + by]?.focus();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-manage-bots=""
        className={twoPane.content(stacked)}
        onEscapeKeyDown={(event) => {
          const leave = views.current.at(-1);
          if (!leave) return;
          event.preventDefault();
          leave();
        }}
      >
        <div className={twoPane.body(stacked)}>
          <div
            className={cn(
              "flex min-w-0 flex-col",
              stacked ? "shrink-0" : "min-h-0 px-ds-3 pt-ds-5",
            )}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              event.preventDefault();
              step(event.key === "ArrowDown" ? 1 : -1);
            }}
          >
            <DialogHeader className="mb-ds-5 px-ds-2">
              <DialogTitle className="text-xl">Manage bots</DialogTitle>
              <DialogDescription className="sr-only">
                Choose a bot to see its settings.
              </DialogDescription>
            </DialogHeader>
            <div className="mb-ds-2 px-ds-2">
              <BotSearch value={query} onChange={search} />
            </div>
            <EdgeFade scroller={list} className={cn(stacked && "max-h-40")}>
              <div
                ref={list}
                role="listbox"
                aria-label="Bots"
                className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-px"
              >
                {matching.map((entry) => (
                  <SidebarItem
                    key={entry.key}
                    type="button"
                    className="shrink-0"
                    role="option"
                    selected={entry === selected}
                    aria-current={undefined}
                    aria-selected={entry === selected}
                    aria-description={
                      entry.privateBot ? "Private bot. Only you can use it." : undefined
                    }
                    tabIndex={entry === selected ? 0 : -1}
                    title={scopeOf(entry) || undefined}
                    onClick={() => pick(entry.key)}
                    icon={entry.avatar}
                    label={entry.name}
                    trailing={entry.privateBot && <PrivateMark />}
                  />
                ))}
                {!matching.length && !!entries.length && (
                  <EmptyState compact title="No matching bots" />
                )}
              </div>
            </EdgeFade>
          </div>
          <div
            className={cn(
              twoPane.well,
              stacked ? "min-h-0 flex-1" : twoPane.wellPlace,
              "overflow-hidden",
            )}
          >
            {selected && (
              // Another bot's settings start afresh, as opening them does.
              <BotSettingsPaneHost key={selected.key} onSubView={onSubView}>
                {selected.panel(onClose, () => setCustomizing(selected.key))}
                {customizing === selected.key && selected.character?.(() => setCustomizing(null))}
              </BotSettingsPaneHost>
            )}
          </div>
          {onCreate && (
            // Where Add a bot has Create bot, and as large.
            <div className={cn("flex shrink-0 flex-col", !stacked && "min-w-0 px-ds-5 pb-ds-5")}>
              <Button size="xl" onClick={onCreate}>
                <Plus />
                New bot
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

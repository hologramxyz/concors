import { useEffect, useRef, useState } from "react";
import { Bot, Plus } from "lucide-react";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { PersonalWorkspace } from "@/personal/tasks";
import { PageSection } from "@/views/settings-primitives";
import { BotCard } from "./bot-card";
import { BotSearch } from "./bot-directory";
import { matchBots } from "./bot-connect";
import { rememberPage } from "./bot-float";
import { useBotRoster, type ChatEntry } from "./bot-roster";
import { ConversationDialog } from "./forms";
import { TeamHeader } from "./parts";
import { useTeam } from "./state";

function Cards({
  bots,
  busy,
  onOpen,
  onEdit,
}: {
  bots: ChatEntry[];
  busy: boolean;
  onOpen: (entry: ChatEntry) => void;
  onEdit: (entry: ChatEntry) => void;
}) {
  return (
    // As many as fit, from the left; a narrow page has one, as wide as it can be.
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(0,280px))] gap-ds-group">
      {bots.map((entry) => (
        <BotCard
          key={entry.key}
          entry={entry}
          busy={busy}
          onOpen={() => onOpen(entry)}
          onEdit={entry.settings || entry.character ? () => onEdit(entry) : undefined}
        />
      ))}
    </ul>
  );
}

/**
 * Manage bots: what each bot is, as cards, a team's apart from the person's own. A bot opens as its
 * full chat here, never floating, and Collapse there leads back to this page.
 */
export function BotsPage(props: PersonalWorkspace & { machine: string }) {
  const { user, home, activeTeam, data, solo, soloData, go } = useTeam();
  const { entries, canCreate, canCreatePersonal } = useBotRoster(props);
  const [query, search] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  // A bot's settings or Customize character, opened from its card.
  const [editing, setEditing] = useState<{ key: string; what: "settings" | "character" } | null>(
    null,
  );
  // Creating a DM may finish after the person has left the page.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // No bots is only said once every list that could have one has answered.
  const waiting = (resource: { data: unknown; error: unknown }) =>
    !resource.data && resource.error == null;
  const loading =
    !!user && (waiting(home) || (!!solo && waiting(soloData)) || (!!activeTeam && waiting(data)));
  const openBot = async (entry: ChatEntry) => {
    setBusy(true);
    fail("");
    try {
      const entered = await entry.enter();
      if (!here.current) return;
      const room = entered ?? entry.draft?.room;
      // A bot on another machine opens there, so there is no way back from it.
      if (room) rememberPage(room, entry.away || entry.indexed ? undefined : () => go("bots"));
      entry.expand(entered);
    } catch (err) {
      if (here.current) fail(describeAuthError(err));
    } finally {
      if (here.current) setBusy(false);
    }
  };
  const editBot = async (entry: ChatEntry) => {
    setEditing({ key: entry.key, what: "settings" });
    if (entry.settings) return;
    // Its settings belong to its chat, which starts as it would on opening it.
    fail("");
    try {
      await entry.enter();
    } catch (err) {
      if (!here.current) return;
      setEditing(null);
      fail(describeAuthError(err));
    }
  };
  const create = () => setCreating(true);
  const matching = matchBots(entries, query);
  const edited = entries.find((entry) => entry.key === editing?.key);
  const cards = {
    busy,
    onOpen: (entry: ChatEntry) => void openBot(entry),
    onEdit: (entry: ChatEntry) => void editBot(entry),
  };
  const groups = [
    { title: "Team", bots: matching.filter((entry) => !entry.own) },
    { title: "Personal", bots: matching.filter((entry) => entry.own) },
  ].filter(({ bots }) => bots.length);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<Bot className="size-ds-icon-sm shrink-0 text-fg-secondary" />}
        title="Manage bots"
      >
        {/* With no bot yet, the page's middle offers the first one, so its header does not as well. */}
        {canCreate && !!entries.length && (
          <Button variant="outline" size="md" onClick={create}>
            <Plus />
            New bot
          </Button>
        )}
      </TeamHeader>
      {entries.length ? (
        // As wide as the Tasks page's content, clear of the floating bot dock.
        <div className="min-h-0 flex-1 overflow-auto py-ds-group pr-[var(--bot-dock-gutter,var(--ds-layout-gutter))] pl-ds-gutter">
          <div className="mb-ds-group w-[280px] max-w-full">
            <BotSearch value={query} onChange={search} />
          </div>
          {error && (
            <p role="alert" className="mb-ds-group text-xs text-status-danger">
              {error}
            </p>
          )}
          {!matching.length ? (
            <EmptyState compact title="No matching bots" inset="flush" />
          ) : activeTeam ? (
            <div>
              {groups.map(({ title, bots }) => (
                <PageSection key={title} title={title}>
                  <Cards {...cards} bots={bots} />
                </PageSection>
              ))}
            </div>
          ) : (
            <Cards {...cards} bots={matching} />
          )}
        </div>
      ) : (
        !loading && (
          <EmptyState
            icon={<Bot />}
            title="No bots yet"
            action={
              canCreate && (
                <Button size="xl" onClick={create}>
                  <Plus />
                  New bot
                </Button>
              )
            }
          />
        )
      )}
      {editing &&
        (editing.what === "settings"
          ? edited?.settings?.(
              () => setEditing(null),
              () => setEditing({ key: editing.key, what: "character" }),
            )
          : edited?.character?.(() => setEditing(null)))}
      {creating && (
        <ConversationDialog
          mode="bot"
          {...(canCreatePersonal ? { personalBot: props } : {})}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

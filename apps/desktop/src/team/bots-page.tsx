import { useEffect, useRef, useState } from "react";
import { Bot, Plus } from "lucide-react";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { PersonalWorkspace } from "@/personal/tasks";
import { PageSection } from "@/views/settings-primitives";
import { BotTemplates } from "./avatars";
import { BotCard } from "./bot-card";
import type { TemplateName } from "./bot-character-views";
import { BotSearch } from "./bot-directory";
import { matchBots } from "./bot-connect";
import { rememberPage } from "./bot-float";
import { useBotRoster, type ChatEntry } from "./bot-roster";
import { ConversationDialog } from "./forms";
import { TeamHeader } from "./parts";
import { useTeam } from "./state";

// As many as fit, from the left; a narrow page has one, as wide as it can be.
const cardGrid = "grid grid-cols-[repeat(auto-fill,minmax(0,280px))] gap-ds-group";

/**
 * Manage bots: what each bot is, as cards, a team's before the person's own. A bot opens as its full
 * chat here, never floating, and Collapse there leads back to this page.
 */
export function BotsPage(props: PersonalWorkspace & { machine: string }) {
  const { user, home, activeTeam, data, solo, soloData, go } = useTeam();
  const { entries, canCreate, canCreatePersonal, templates } = useBotRoster(props);
  const [query, search] = useState("");
  // Adding a bot, from a template picked here or from the dialog's own first one.
  const [creating, setCreating] = useState<{ template?: TemplateName } | null>(null);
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
  const create = () => setCreating({});
  // Each kind keeps the order the lists show it in.
  const matching = matchBots(entries, query).sort((a, b) => Number(a.own) - Number(b.own));
  const edited = entries.find((entry) => entry.key === editing?.key);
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
          ) : (
            <ul className={cardGrid}>
              {matching.map((entry) => (
                <BotCard
                  key={entry.key}
                  entry={entry}
                  busy={busy}
                  // In Personal every bot is only the person's, so no card says it.
                  onlyMe={entry.own && !!activeTeam}
                  onOpen={() => void openBot(entry)}
                  onEdit={entry.settings || entry.character ? () => void editBot(entry) : undefined}
                />
              ))}
            </ul>
          )}
          {canCreate && templates && (
            <PageSection title="Choose a template">
              <div className={cardGrid}>
                <BotTemplates onPick={(template) => setCreating({ template })} />
              </div>
            </PageSection>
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
          {...creating}
          {...(canCreatePersonal ? { personalBot: props } : {})}
          onClose={() => setCreating(null)}
        />
      )}
    </div>
  );
}

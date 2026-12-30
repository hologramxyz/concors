import { useEffect, useRef, useState } from "react";
import { Bot, Plus } from "lucide-react";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { PersonalWorkspace } from "@/personal/tasks";
import { BotRow, BotSearch, NewBot } from "./bot-directory";
import { matchBots } from "./bot-connect";
import { rememberPage } from "./bot-float";
import { useLoadPreviews } from "./bot-previews";
import { useBotRoster, type ChatEntry } from "./bot-roster";
import { ConversationDialog } from "./forms";
import { TeamHeader } from "./parts";
import { useTeam } from "./state";

/**
 * Manage bots: the Bots panel's list as a page. A bot opens as its full chat here, never floating,
 * and Collapse there leads back to this page.
 */
export function BotsPage(props: PersonalWorkspace & { machine: string }) {
  const { user, home, activeTeam, data, solo, soloData, go } = useTeam();
  const { entries, scopeOf, canCreate, canCreatePersonal } = useBotRoster(props);
  const [query, search] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  // Creating a DM may finish after the person has left the page.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  useLoadPreviews(
    entries.map((entry) => entry.preview),
    true,
  );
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
      if (room && !entry.away && !entry.indexed) rememberPage(room, () => go("bots"));
      entry.expand(entered);
    } catch (err) {
      if (here.current) fail(describeAuthError(err));
    } finally {
      if (here.current) setBusy(false);
    }
  };
  const create = () => setCreating(true);
  const matching = matchBots(entries, query);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<Bot className="size-ds-icon-sm shrink-0 text-fg-secondary" />}
        title="Manage bots"
      >
        {/* With no bot yet, the page's middle offers the first one, so its header does not as well. */}
        {canCreate && !!entries.length && <NewBot busy={busy} onCreate={create} />}
      </TeamHeader>
      {entries.length ? (
        // As wide as the Tasks page's content, clear of the floating bot dock.
        <div className="min-h-0 flex-1 overflow-auto py-ds-group pr-[var(--bot-dock-gutter,var(--ds-layout-gutter))] pl-ds-gutter">
          {(entries.length > 1 || query) && <BotSearch value={query} onChange={search} />}
          {error && (
            <p role="alert" className="px-ds-2 pt-ds-2 text-xs text-status-danger">
              {error}
            </p>
          )}
          <div className="space-y-px pt-ds-2">
            {matching.map((entry) => (
              <BotRow
                key={entry.key}
                entry={entry}
                scope={scopeOf(entry)}
                busy={busy}
                onOpen={() => void openBot(entry)}
              />
            ))}
            {!matching.length && <EmptyState compact title="No matching bots" />}
          </div>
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

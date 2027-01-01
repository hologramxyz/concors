import { useRef, useState } from "react";
import type { TeamView } from "@concors/api-client";
import { Hash, Lock, Users } from "lucide-react";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Checkbox } from "@/components/ui/choice";
import { EmptyState } from "@/components/ui/empty-state";
import { fieldHelp } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { ListRow } from "@/components/ui/list-row";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SectionLabel } from "@/components/ui/section-label";
import { Select, SelectOption } from "@/components/ui/select";
import { PersonAvatar } from "./avatars";
import { accessOf, shareCommand, type Access, type Who } from "./bot-sharing";
import { useTeam } from "./state";

type Member = TeamView["members"][number];

const row = "!px-0 hover:bg-transparent";
const icon = "size-ds-icon-sm text-fg-secondary";
/** A list this long gets a search field. */
const SEARCH_FROM = 6;

/**
 * Who can reach a bot, in one place: its channels, whose members can always mention it, and its
 * direct messages, which the owner opens to everyone or to people they pick. Without `choose` it
 * only says who.
 */
export function WhoHasAccess({
  channels,
  joined = [],
  direct,
  choose,
  note,
  status,
}: {
  /** Whose channels the bot can join. A bot on the owner's machine joins none. */
  channels: "team" | "own" | "none";
  /** The names of the channels it is in. */
  joined?: string[];
  /** What the direct messages row says when there is nothing to choose. */
  direct?: string;
  choose?: {
    team: string;
    access: Access;
    peers: Member[];
    /** Older servers cannot open every kind of bot to the whole team. */
    everyone: boolean;
    onChange: (access: Access) => void;
  };
  note?: string | undefined;
  status?: string;
}) {
  const who = choose?.access.who;
  const picked = choose?.peers.filter((p) => choose.access.people.includes(p.id)).length;
  const Direct = who === "me" || (!choose && !direct) ? Lock : Users;
  const summary = !choose
    ? (direct ?? "Private to you")
    : who === "me"
      ? "Private to you"
      : who === "everyone"
        ? "Includes people who join later"
        : picked
          ? `${picked} of ${choose.peers.length} teammates`
          : "No one picked yet";
  return (
    <section aria-label="Who has access" className="grid grid-cols-1 gap-ds-1">
      <div className="flex items-center justify-between gap-ds-2">
        <SectionLabel className="!px-0">Who has access</SectionLabel>
        <span role="status" className={fieldHelp}>
          {status}
        </span>
      </div>
      <ListRow
        className={row}
        leading={<Hash className={icon} />}
        title="In channels"
        preview={
          channels === "team"
            ? who === "me"
              ? inItsChannels(joined)
              : "Anyone in the channel"
            : channels === "own"
              ? "Only you"
              : "Not available"
        }
        meta={channels !== "none" && "Can mention"}
      />
      <ListRow
        className={row}
        leading={<Direct className={icon} />}
        title="Direct messages"
        preview={
          // Beside the select there is no room for the longest line on a phone: it wraps.
          <span className="block whitespace-normal">{summary}</span>
        }
        actions={
          choose && (
            <Select
              aria-label="Direct messages"
              value={choose.access.who}
              onValueChange={(next) => choose.onChange({ ...choose.access, who: next as Who })}
              className="w-48 shrink-0"
            >
              <SelectOption value="me">Only me</SelectOption>
              {choose.everyone && (
                <SelectOption value="everyone">Everyone in {choose.team}</SelectOption>
              )}
              <SelectOption value="people">Specific people</SelectOption>
            </Select>
          )
        }
      />
      {choose && who === "people" && (
        <People
          peers={choose.peers}
          picked={choose.access.people}
          onChange={(people) => choose.onChange({ ...choose.access, people })}
        />
      )}
      {note && <p className={`${fieldHelp} pt-ds-1`}>{note}</p>}
    </section>
  );
}

/** Beside "Only me", names the channels, so the two rows don't read as contradicting each other. */
function inItsChannels([first, ...rest]: string[]) {
  if (!first) return "Anyone in channels it joins";
  return rest.length ? "Anyone in its channels" : "Anyone in #" + first;
}

function People({
  peers,
  picked,
  onChange,
}: {
  peers: Member[];
  picked: string[];
  onChange: (people: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  // People picked before the list opened come first. Ticking a box never moves its row.
  const [first] = useState(picked);
  const wanted = query.trim().toLowerCase();
  const shown = peers
    .filter((p) => p.name.toLowerCase().includes(wanted))
    .sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)));
  return (
    <div role="group" aria-label="Teammates" className="grid grid-cols-1 gap-ds-1 pt-ds-1">
      {peers.length >= SEARCH_FROM && (
        <Input
          aria-label="Search teammates"
          placeholder="Search teammates"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter would submit the form this sits in.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
      )}
      <ScrollArea className="max-h-52">
        {shown.map((person) => (
          <label
            key={person.id}
            className="flex min-w-0 cursor-pointer items-center gap-ds-2 rounded-ds-md p-ds-2 text-ui hover:bg-fill-hover pointer-coarse:min-h-(--ds-size-touch)"
          >
            <PersonAvatar id={person.id} name={person.name} image={person.image} size={20} />
            <span className="truncate">{person.name}</span>
            <Checkbox
              className="ml-auto"
              checked={picked.includes(person.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...picked, person.id]
                    : picked.filter((id) => id !== person.id),
                )
              }
            />
          </label>
        ))}
      </ScrollArea>
      {!shown.length && (
        <EmptyState
          compact
          role="status"
          title={peers.length ? `No teammate matches “${query.trim()}”` : "No teammates yet"}
        />
      )}
    </div>
  );
}

/**
 * The section in an existing bot's settings. The owner's choice is saved as it is made, so closing
 * the settings can never leave a bot more open than they show.
 */
export function BotSharing({ bot }: { bot: TeamView["bots"][number] }) {
  const { user, team, solo, data, home } = useTeam();
  const [draft, setDraft] = useState<Access | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  // Changes made while one is saving wait for it, and only the last of them is sent.
  const queue = useRef(Promise.resolve());
  const latest = useRef(0);
  const note = bot.externalProvider
    ? bot.owner === user
      ? "Messages use your provider account. No Concors credits."
      : "Messages use the owner’s provider account. No Concors credits."
    : "Each person uses their own credits.";
  // Told by the space the bot is in, not the chat behind: Team settings can open over a private one.
  if (!team || team.id === solo?.id) return <WhoHasAccess channels="own" />;
  if (bot.owner !== user)
    return (
      <WhoHasAccess
        channels="team"
        direct={
          bot.sharedWithTeam
            ? "Everyone in " + team.name
            : bot.canDm
              ? "Shared with you"
              : "Not shared with you"
        }
        note={note}
      />
    );
  const peers = data.data?.members.filter((m) => m.id !== user) ?? [];
  const everyone = !!(bot.externalProvider ? home.data?.externalSharing : home.data?.teamSharing);
  const change = (access: Access) => {
    setDraft(access);
    setError("");
    setStatus("Saving…");
    const mine = ++latest.current;
    queue.current = queue.current.then(async () => {
      if (mine !== latest.current) return;
      try {
        await api.teamCommand(team.id, shareCommand(bot.id, access, peers, everyone));
      } catch (err) {
        if (mine !== latest.current) return;
        // Back to what the server holds: an unsaved choice must not look like the bot's access.
        setDraft(null);
        setStatus("");
        setError(describeAuthError(err));
        return;
      }
      const open = access.who !== "people" || peers.some((p) => access.people.includes(p.id));
      // With no one picked it is the same as Only me, and opens as that next time.
      if (mine === latest.current) setStatus(open ? "Saved" : "Only you for now");
      // Saved either way: a failed refresh is retried with the team's next one.
      await data.refresh().catch(() => undefined);
    });
  };
  return (
    <div className="grid grid-cols-1 gap-ds-2">
      <WhoHasAccess
        channels="team"
        joined={(data.data?.rooms ?? [])
          .filter((room) => room.kind === "channel" && room.bots.includes(bot.id))
          .map((room) => room.name)}
        choose={{
          team: team.name,
          access: draft ?? accessOf(bot),
          peers,
          everyone,
          onChange: change,
        }}
        note={note}
        status={status}
      />
      {error && (
        <p role="alert" className="text-ui text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
}

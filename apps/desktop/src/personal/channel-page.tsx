import { useContext, useState } from "react";
import { Hash, MessageSquarePlus, Settings2, UserRound } from "lucide-react";
import { agentProviderName } from "@concors/protocol";
import { EmptyState } from "@/components/ui/empty-state";
import { Chat } from "@/agents/chat";
import { useAgents } from "@/agents/context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CompactLayoutContext } from "@/components/compact-layout";
import { TeamHeader } from "@/team/parts";
import { useTeam } from "@/team/state";
import { shortAge } from "@/lib/format-date";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { type PersonalChannel } from "./channels";
import { type PersonalWorkspace, StartChat } from "./tasks";
import { personalTasks, taskSummary, type PersonalTask } from "./work";
import { useBriefs } from "./use-briefs";
import { Checkbox } from "@/components/ui/choice";
import { Select, SelectOption } from "@/components/ui/select";

function ChannelEditor({
  channel,
  rows,
  close,
}: {
  channel?: PersonalChannel;
  rows: PersonalTask[];
  close: () => void;
}) {
  const { personal, go } = useTeam();
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) close();
      }}
    >
      <DialogContent>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const name = String(form.get("name") ?? "")
              .trim()
              .replace(/^#+/, "")
              .trim();
            if (!removing && !name) return setError("Choose a channel name.");
            const id = channel?.id ?? crypto.randomUUID();
            const sessions = form.getAll("session").map(String);
            try {
              if (removing && channel) personal.save(channel, true);
              else personal.save({ id, name, sessions });
              close();
              if (removing) go("personal");
              else go("personal-channel", id);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Couldn’t update channel.");
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {removing
                ? "Remove personal channel?"
                : channel
                  ? "Edit personal channel"
                  : "New personal channel"}
            </DialogTitle>
            <DialogDescription>
              {removing
                ? "Your agent chats will stay in their workspaces."
                : "Group your own agent chats on this device. Each agent sees only its own conversation."}
            </DialogDescription>
          </DialogHeader>
          {!removing && (
            <>
              <label className="grid gap-2 text-ui">
                Channel name
                <Input
                  autoFocus
                  required
                  name="name"
                  placeholder="release"
                  maxLength={80}
                  defaultValue={channel?.name}
                />
              </label>
              <fieldset className="min-h-0 overflow-y-auto">
                <legend className="mb-2 text-ui font-medium">Agent chats</legend>
                {!rows.length && (
                  <p className="text-ui text-fg-secondary">
                    Start a chat in a workspace, then add it here.
                  </p>
                )}
                {rows.map(({ agent, title, project }) => (
                  <label
                    key={agent.id}
                    className="flex items-center gap-3 rounded-ds-sm p-ds-2 text-ui hover:bg-fill-hover"
                  >
                    <Checkbox
                      name="session"
                      value={agent.id}
                      defaultChecked={channel?.sessions.includes(agent.id)}
                    />
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="truncate">{title}</span>
                      <span className="truncate text-xs text-fg-secondary">
                        <span className="mr-ds-3">{project}</span>
                        {agent.providerLabel ?? agentProviderName(agent.provider)}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {error && (
            <p role="alert" className="text-ui text-status-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            {channel && !removing && (
              <Button
                className="mr-auto text-status-danger"
                type="button"
                variant="ghost"
                onClick={() => setRemoving(true)}
              >
                Remove channel
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant={removing ? "destructive" : "default"}>
              {removing ? "Remove" : channel ? "Save changes" : "Create channel"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A channel brings independent agent conversations together. Choosing the recipient
 * opens that chat's own composer so permissions, drafts and history stay with the agent. */
export function PersonalChannelPage(props: PersonalWorkspace) {
  const { personal, place, go } = useTeam();
  const compact = useContext(CompactLayoutContext);
  const channel = personal.channels.find((c) => c.id === place.room);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState("");
  const rows = personalTasks(useAgents(), props.workspace);
  const members = rows.filter((t) => channel?.sessions.includes(t.agent.id));
  const current = members.find((t) => t.agent.id === selected);
  const briefs = useBriefs(members);
  const now = useMinuteClock();
  if (!channel)
    return (
      <>
        <TeamHeader title="Personal channels" />
        {personal.available && !place.room ? (
          <ChannelEditor rows={rows} close={() => go("personal")} />
        ) : (
          <div className="p-6 text-ui">
            Channel unavailable on this machine.{" "}
            <Button variant="outline" onClick={() => go("personal")}>
              Back to tasks
            </Button>
          </div>
        )}
      </>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<Hash className="size-ds-icon-sm" />}
        title={channel.name}
        detail="Personal channel"
      >
        <Button
          size="md"
          variant="ghost"
          aria-label="Edit personal channel"
          onClick={() => setEditing(true)}
        >
          <Settings2 />
          {!compact && "Edit channel"}
        </Button>
      </TeamHeader>
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2 text-ui">
        <UserRound className="size-ds-icon-sm text-fg-secondary" />
        <span className="text-fg-secondary">Only you</span>
        {!!members.length && (
          <Select
            aria-label="Channel conversation"
            className="ml-auto max-w-[65%]"
            value={current?.agent.id ?? ""}
            onValueChange={setSelected}
          >
            <SelectOption value="">Latest updates</SelectOption>
            {members.map((t) => (
              <SelectOption key={t.agent.id} value={t.agent.id}>
                <span className="mr-ds-3">{t.title}</span>
                {t.project}
              </SelectOption>
            ))}
          </Select>
        )}
      </div>
      {current ? (
        <Chat key={current.agent.id} sessionId={current.agent.id} canEdit={props.canEdit} />
      ) : !rows.length ? (
        <StartChat {...props} />
      ) : !members.length ? (
        <EmptyState
          icon={<MessageSquarePlus />}
          title="No chats here yet"
          description="Choose agent chats to follow here."
          action={
            <Button size="md" onClick={() => setEditing(true)}>
              Add chats
            </Button>
          }
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-chat divide-y p-4">
            {members.map(({ agent, project, title, stage }) => (
              <button
                type="button"
                className="flex w-full flex-col gap-1 rounded-ds-sm px-ds-3 py-ds-4 text-left text-ui hover:bg-fill-hover"
                key={agent.id}
                onClick={() => setSelected(agent.id)}
              >
                <span className="flex w-full items-center gap-2 text-xs text-fg-secondary">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="mr-ds-3">{project}</span>
                    {agent.providerLabel ?? agentProviderName(agent.provider)}
                  </span>
                  <span className="flex shrink-0 gap-ds-3">
                    <span>{stage}</span>
                    {shortAge(agent.updatedAt, now)}
                  </span>
                </span>
                <span className="font-medium wrap-anywhere">{title}</span>
                <span className="line-clamp-3 wrap-anywhere">
                  {taskSummary(agent, briefs?.get(agent.id))}
                </span>
                <span className="mt-1 text-xs text-fg-secondary">Open chat to reply →</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {editing && <ChannelEditor channel={channel} rows={rows} close={() => setEditing(false)} />}
    </div>
  );
}

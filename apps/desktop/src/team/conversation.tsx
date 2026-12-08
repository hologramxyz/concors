import { useContext, useEffect, useRef, useState } from "react";
import type { TeamView } from "@concors/api-client";
import { Send, Users } from "lucide-react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useApiResource } from "@/data/api-resource";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { describeAuthError } from "@/auth/auth-state";
import { useTeam, roomName } from "./state";
import { BotMark } from "./sidebar";
import { ConversationForm } from "./forms";
import { actionLabel, runPersonalAction, workspaceContext } from "./machine";
export function TeamConversation({
  id,
  teamId,
  view,
  machine,
  workspace,
}: {
  id: string;
  teamId: string;
  view: TeamView;
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { data, user, home } = useTeam();
  const room = view.rooms.find((r) => r.id === id);
  const thread = useApiResource("team-room:" + teamId + ":" + id, () => api.teamRoom(teamId, id));
  const conn = useContext(TerminalConnectionContext);
  const [draft, setDraft] = useState(""),
    [projectId, setProject] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [members, setMembers] = useState(false),
    [result, setResult] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const retry = useRef({ id: crypto.randomUUID(), key: "" });
  const last = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const i = setInterval(() => {
      if (document.visibilityState === "visible") void thread.resource.load(0, true);
    }, 2500);
    return () => clearInterval(i);
  }, [thread.resource]);
  useEffect(() => {
    last.current?.scrollIntoView({ block: "nearest" });
  }, [thread.data?.messages.length]);
  const project = workspace?.projects.find((p) => p.id === projectId);
  if (!room) return <p>This conversation is unavailable.</p>;
  const doWork = async (work: () => Promise<void>) => {
    setPending(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setPending(false);
      await Promise.all([thread.refresh(), data.refresh(), home.refresh()]);
    }
  };
  const send = async () => {
    if (!draft.trim() || pending) return;
    const binding = project
      ? { machine, project: project.id, layout: workspaceContext(project) }
      : null;
    const key = JSON.stringify([draft, binding]);
    if (key !== retry.current.key) retry.current = { key, id: crypto.randomUUID() };
    await doWork(async () => {
      const receipt = await api.sendTeamMessage(teamId, id, {
        id: retry.current.id,
        text: draft,
        binding,
      });
      setDraft("");
      setProject("");
      retry.current.key = "";
      if (binding && conn && mounted.current) {
        const updated = await api.teamRoom(teamId, id);
        const turns = new Set(
          updated.turns.filter((t) => t.messageId === receipt.id).map((t) => t.id),
        );
        const completed: string[] = [];
        for (const a of updated.actions) {
          if (!mounted.current) break;
          if (
            turns.has(a.turnId) &&
            a.status === "pending" &&
            a.project === binding.project &&
            a.machine === machine &&
            a.operation.kind !== "merge_pr" &&
            a.operation.kind !== "interrupt_session"
          ) {
            completed.push(await runPersonalAction(a, machine, conn));
          }
        }
        setResult(completed.join("\n\n"));
      }
    });
  };
  return (
    <section className="flex h-full min-h-80 flex-col">
      <header className="flex items-center gap-3 border-b px-5 py-3">
        <h2 className="font-medium">
          {room.kind === "channel" ? "# " : ""}
          {roomName(room, view, user)}
        </h2>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setMembers(!members)}>
          <Users />
          {room.people.length + room.bots.length}
        </Button>
      </header>
      {members && (
        <div className="max-h-80 space-y-2 overflow-y-auto border-b px-5 py-3">
          <p>
            {[
              ...view.members.filter((m) => room.people.includes(m.id)).map((m) => m.name),
              ...view.bots.filter((b) => room.bots.includes(b.id)).map((b) => "@" + b.name),
            ].join(", ")}
          </p>
          {room.kind === "channel" && <ConversationForm mode="add" roomId={id} />}
        </div>
      )}
      <div
        role="log"
        aria-label="Conversation"
        className="min-h-0 flex-1 overflow-y-auto px-5 py-4"
      >
        <div className="mx-auto max-w-3xl space-y-4">
          {thread.data?.messages.map((m) => {
            const bot = view.bots.find((b) => b.id === m.botId);
            const author =
              bot?.name ?? view.members.find((p) => p.id === m.userId)?.name ?? "Former member";
            return (
              <article key={m.id}>
                <header className="mb-1 flex items-center gap-2 text-xs font-medium">
                  {bot && <BotMark name={author} />} {author}
                  <time className="text-muted-foreground">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </header>
                <p className="text-sm break-words whitespace-pre-wrap">{m.text}</p>
              </article>
            );
          })}
          {thread.data?.turns
            .filter((t) => t.status === "reserved")
            .map((t) => (
              <div key={t.id} className="text-xs text-muted-foreground">
                Waiting for @{view.bots.find((b) => b.id === t.botId)?.name}…
              </div>
            ))}
          {thread.data?.actions.map((a) => (
            <div key={a.id} className="rounded-lg border p-3 text-sm">
              <strong>{actionLabel(a.operation)}</strong>
              <p className="text-muted-foreground">
                {workspace?.projects.find((p) => p.id === a.project)?.name ?? "Original workspace"}{" "}
                · {a.status}
              </p>
              {"instruction" in a.operation && (
                <p className="my-1 whitespace-pre-wrap">{a.operation.instruction}</p>
              )}
              {a.status === "pending" && (
                <Button
                  variant="outline"
                  disabled={
                    pending ||
                    !conn ||
                    machine !== a.machine ||
                    !workspace?.projects.some((p) => p.id === a.project)
                  }
                  onClick={() =>
                    void doWork(async () => {
                      if (conn) setResult(await runPersonalAction(a, machine, conn));
                    })
                  }
                >
                  Run on my machine
                </Button>
              )}
            </div>
          ))}
          {result && (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                Result on your machine · only visible to you
              </p>
              <pre className="rounded border p-2 text-xs whitespace-pre-wrap">{result}</pre>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDraft(result.slice(0, 4000))}
              >
                Use in message
              </Button>
            </div>
          )}
          <div ref={last} />
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="mx-auto grid w-full max-w-3xl gap-2 px-4 pb-4"
      >
        {!!(error || thread.error) && (
          <p role="alert" className="text-xs text-destructive">
            {error || describeAuthError(thread.error)}
          </p>
        )}
        <div className="rounded-xl border bg-card p-2">
          <Textarea
            aria-label="Message"
            maxLength={4000}
            disabled={pending}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={
              room.kind === "channel"
                ? "Message the channel, or @mention a bot…"
                : "Write a message…"
            }
            className="resize-none border-0 shadow-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            {view.bots
              .filter((b) => room.bots.includes(b.id) && room.kind === "channel")
              .map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setDraft((d) => (d ? d + " " : "") + "@" + b.name + " ")}
                  className="rounded px-1.5 text-xs text-muted-foreground hover:bg-muted"
                >
                  @{b.name}
                </button>
              ))}
            {room.bots.length > 0 && (
              <select
                aria-label="Personal workspace for this request"
                value={project?.id ?? ""}
                onChange={(e) => setProject(e.target.value)}
                className="max-w-48 rounded bg-background text-xs"
              >
                <option value="">Team tools only</option>
                {workspace?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {project && (
              <span className="text-xs text-muted-foreground">
                Use {project.name} for this message
              </span>
            )}
            <Button
              className="ml-auto"
              type="submit"
              aria-label="Send message"
              disabled={!draft.trim() || pending}
            >
              <Send />
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiNetworkError, type ChatShare, type StartChatShare } from "@concors/api-client";
import { useProviders } from "./use-share-providers";

import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { useFleet, type Fleet } from "@/machines/fleet-context";
import { useTeam } from "./state";
import { projectsFor, shareChoice } from "./share-inventory";
import { createShareSession, forkDraft } from "./share-session";
import { HostJobsContext } from "./host-jobs";
import { useHostIndex } from "./use-host-index";
import { HostSharesContext, SharingContext } from "./sharing";
import type { Destination, ShareChoice, ShareMachine, Sharing } from "./share-types";
import { canWatch, grantWatch, revokeWatch, WatchPublisher } from "./watch-publisher";

const fetchJobs = () => api.hostJobs();
const fetchShares = () => api.hostShares();
type Index = Awaited<ReturnType<typeof api.chatShares>>;
interface Props {
  children: ReactNode;
}
export function SharingProvider({ children }: Props) {
  const { home, activeTeam, user } = useTeam();
  const fleet = useFleet();
  const teamId = home.data?.chatShares && user && activeTeam && fleet ? activeTeam.id : "";
  const enabled = !!(home.data?.chatShares && user && fleet);
  const jobs = useHostIndex(home.data?.sessionJobs && user && fleet ? user : "", fetchJobs);
  const host = useHostIndex(enabled ? user : "", fetchShares);
  const value = useTeamShares(teamId, user ?? "", fleet, host.refresh);
  return (
    <SharingContext value={value}>
      {value && fleet && (
        <WatchPublisher teamId={teamId} machineId={fleet.focused} shares={value.shares} />
      )}
      <HostSharesContext
        value={
          enabled
            ? {
                shares: host.data,
                async stop(s) {
                  if (value && s.teamId === teamId) {
                    const current = value.shares.find((x) => x.id === s.id);
                    if (current) return value.stop(current);
                  }
                  await api.stopChatShare(s.teamId, s.id);
                  const c = fleet.sources.find((x) => x.host.machineId === s.machineId)?.connection
                    .transport;
                  if (canWatch(c)) void revokeWatch(c, s.id).catch(() => undefined);
                  apiCache().invalidate("team-room:" + s.teamId + ":" + s.roomId);
                  await host.refresh();
                },
              }
            : null
        }
      >
        <HostJobsContext value={home.data?.sessionJobs ? jobs : null}>{children}</HostJobsContext>
      </HostSharesContext>
    </SharingContext>
  );
}

function useShares(teamId: string, user: string) {
  const [current, set] = useState<{ user: string; teamId: string; index: Index }>();
  const index = current?.user === user && current.teamId === teamId ? current.index : undefined;
  const request = useRef({ generation: 0 });
  const refresh = useCallback(async () => {
    const id = ++request.current.generation;
    try {
      const next = await api.chatShares(teamId);
      if (id === request.current.generation) set({ user, teamId, index: next });
    } catch {
      if (id === request.current.generation) set(undefined);
    }
  }, [teamId, user]);
  useEffect(() => {
    if (!teamId) return;
    const control = request.current;
    let timer: number;
    let active = true;
    const poll = async () => {
      await refresh();
      if (active) timer = window.setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => {
      active = false;
      control.generation++;
      clearTimeout(timer);
    };
  }, [refresh, teamId]);
  return { index, refresh };
}

function useTeamShares(
  teamId: string,
  user: string,
  fleet: Fleet | null,
  refreshHost: () => Promise<void>,
): Sharing | null {
  const state = useTeam();
  const { index, refresh } = useShares(teamId, user);
  const [selected, setSelected] = useState<ChatShare | null>(null);
  const busy = useRef(new Set<string>());
  const providers = useProviders(teamId ? fleet : null);
  const room = state.place.section === "room" && !state.place.solo ? state.place.room : undefined;
  if (selected && (selected.teamId !== teamId || selected.roomId !== room)) setSelected(null);
  if (!fleet || !teamId || !index) return null;
  const { shares, artifacts } = index;
  const channels = (state.data.data?.rooms ?? []).filter((r) => r.kind === "channel");
  const chats: ShareChoice[] = [];
  const destinations: ShareMachine[] = [];
  for (const source of fleet.sources) {
    const projects = projectsFor(source);
    const c = source.connection.transport;
    if (!canWatch(c) || !source.canEdit || source.indexed) continue;
    destinations.push({
      id: source.host.machineId,
      name: source.host.label,
      projects,
      agents: providers.get(c)?.agents ?? [],
    });
    for (const a of source.agents) {
      const choice = shareChoice(source, a, teamId, user, projects);
      if (choice && (!choice.roomId || channels.some((r) => r.id === choice.roomId)))
        chats.push(choice);
    }
  }
  const changed = (roomId: string) => {
    apiCache().invalidate("team-room:" + teamId + ":" + roomId);
    void state.data.refresh();
    return Promise.all([refresh(), refreshHost()]);
  };
  const machine = (id: string) => {
    const source = fleet.sources.find((s) => s.host.machineId === id && !s.indexed && s.canEdit);
    const c = source?.connection.transport;
    if (!source || !canWatch(c)) throw new Error("Reconnect your machine and try again.");
    return { source, c };
  };
  const publish = async (chat: ShareChoice, roomId: string, note: string, threadId?: string) => {
    const { machineId, sessionId, projectId, projectName, title, provider, repository, actionId } =
      chat;
    if (!channels.some((r) => r.id === roomId) || (chat.roomId && chat.roomId !== roomId))
      throw new Error("Choose an available channel.");
    const { c } = machine(machineId);
    const key = JSON.stringify([machineId, sessionId, roomId]);
    if (busy.current.has(key)) throw new Error("This chat is already being shared.");
    busy.current.add(key);
    try {
      const target = { roomId, machineId, sessionId, projectId };
      const id = await grantWatch(
        c,
        { ...target, teamId, hostId: user },
        !!state.home.data?.chatActivity,
      );
      const body: StartChatShare = {
        id,
        ...target,
        projectName,
        title,
        note,
        ...(threadId ? { threadId } : {}),
        ...(provider ? { provider } : {}),
        ...(repository ? { repository } : {}),
        ...(actionId ? { actionId } : {}),
      };
      try {
        const receipt = await api.shareChat(teamId, body).catch((e) => {
          if (e instanceof ApiNetworkError) return api.shareChat(teamId, body);
          throw e;
        });
        if (receipt.id !== id) await revokeWatch(c, id).catch(() => undefined);
      } catch (e) {
        if (!(e instanceof ApiNetworkError)) await revokeWatch(c, id).catch(() => undefined);
        throw e;
      } finally {
        await changed(roomId);
      }
    } finally {
      busy.current.delete(key);
    }
  };
  const origin = (machine: string, id: string) =>
    JSON.stringify(["concors:fork", user, teamId, machine, id]);
  const create = async (d: Destination, name: string, draft: string, share?: ChatShare) => {
    const { source, c } = machine(d.machineId);
    const target = destinations.find((m) => m.id === d.machineId);
    const p = target?.projects.find((p) => p.id === d.projectId);
    if (
      !p ||
      !target?.agents.includes(d.agent) ||
      (share?.repository && p.repository?.toLowerCase() !== share.repository.toLowerCase())
    )
      throw new Error("Check the destination project and agent.");
    if (draft.length > 16000) throw new Error("Shorten the context to fit in the first message.");
    const agent = await createShareSession(c, d, name.slice(0, 100), draft);
    if (share)
      try {
        localStorage.setItem(origin(d.machineId, agent.id), share.id);
      } catch {
        /* Optional backlink. */
      }
    return { source, agent };
  };
  const value: Sharing = {
    teamId,
    user,
    channels,
    chats,
    shares,
    artifacts,
    destinations,
    discovery: !!state.home.data?.chatDiscovery,
    selectedId:
      shares.find((s) => s.id === selected?.id && !s.revoked && s.roomId === room)?.id ?? null,
    select(id) {
      const next = shares.find((s) => s.id === id && !s.revoked) ?? null;
      setSelected(next);
      if (next) state.go("room", next.roomId);
    },
    share: publish,
    async stop(s) {
      await api.stopChatShare(teamId, s.id);
      if (s.machineId) {
        const c = fleet.sources.find((x) => x.host.machineId === s.machineId)?.connection.transport;
        if (canWatch(c)) void revokeWatch(c, s.id).catch(() => undefined);
      }
      await changed(s.roomId);
    },
    async save(s, saved) {
      await api.saveChatShare(teamId, s.id, saved);
      await refresh();
    },
    async saveArtifact(s, a) {
      await api.saveShareArtifact(teamId, s.id, { id: crypto.randomUUID(), ...a });
      await refresh();
    },
    async fork(s, d, turns) {
      const { snapshot } = await api.watchChat(teamId, s.id);
      if (
        !turns.length ||
        !snapshot ||
        turns.some(
          (t, i) => t.role !== snapshot.turns[i]?.role || t.text !== snapshot.turns[i]?.text,
        )
      )
        throw new Error("This chat changed. Review it before forking.");
      const { source, agent } = await create(d, "Fork of " + s.title, forkDraft(turns), s);
      fleet.visit(source.host, { kind: "agent", id: agent.id });
    },
    async start(roomId, threadId, d, context, message) {
      const draft = context
        ? "Thread context (quoted for reference)\n" +
          context
            .split("\n")
            .map((l) => "> " + l)
            .join("\n") +
          "\n\n" +
          message
        : message;
      const { source, agent } = await create(d, message.slice(0, 70), draft);
      const chat = shareChoice(source, agent, teamId, user);
      try {
        if (!chat) throw new Error("Could not identify the new chat.");
        await publish(chat, roomId, "", threadId);
      } catch (e) {
        fleet.report(e);
        throw new Error(
          "Your draft was created. Check sharing from its project before continuing.",
          { cause: e },
        );
      }
      fleet.visit(source.host, { kind: "agent", id: agent.id });
    },
    source(machine, id) {
      try {
        const key = localStorage.getItem(origin(machine, id));
        return shares.find((s) => s.id === key && !s.revoked);
      } catch {
        return undefined;
      }
    },
    clone(id) {
      fleet.visit(machine(id).source.host, { kind: "clone" });
    },
  };
  if (!state.home.data?.chatDiscovery) {
    delete value.start;
    delete value.saveArtifact;
    value.artifacts = [];
  }
  return value;
}

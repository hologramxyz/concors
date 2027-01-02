import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ApiNetworkError,
  type ChatShare,
  type HostShare,
  type ShareAccess,
  type ShareTo,
  type StartChatShare,
} from "@concors/api-client";
import { ensureBotRoom } from "./bot-room";
import { forkOrigin, rememberForkOrigin } from "./fork-origin";
import { useProviders } from "./use-share-providers";

import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { useFleet, type Fleet } from "@/machines/fleet-context";
import { useTeam } from "./state";
import { projectsFor, shareChoice } from "./share-inventory";
import { createShareSession, forkDraft } from "./share-session";
import { clearEndedBotWork, endedBotWork } from "./ended-bot-work";
import { HostJobsContext, hostIndexes } from "./host-jobs";
import { deliveredTo } from "./session-completions";
import { useHostIndex } from "./use-host-index";
import { HostSharesContext, SharingContext } from "./sharing";
import type { ShareChoice, ShareMachine, Sharing } from "./share-types";
import { shareRecipients } from "./share-choices";
import { canWatch, grantWatch, revokeWatch, WatchPublisher } from "./watch-publisher";

const fetchJobs = () => api.hostJobs();
const fetchShares = () => api.hostShares();
type Index = Awaited<ReturnType<typeof api.chatShares>>;
interface Props {
  children: ReactNode;
}
/** Chats whose queue was paused by ending a job's turn for a changed note, until handed back. */
const noteChanged = new Map<string, string>();

export function SharingProvider({ children }: Props) {
  const { home, activeTeam, user, solo, soloData } = useTeam();
  const fleet = useFleet();
  const enabled = !!(home.data?.chatShares && user && fleet);
  // In Personal a chat is still given to a bot, through the person's own space.
  const teamId = enabled ? (activeTeam?.id ?? solo?.id ?? "") : "";
  // Bot jobs load without chat sharing: a stuck bot stays answerable when the team shares no chats.
  const jobs = useHostIndex(hostIndexes(home.data, fleet ? user : null).jobs, fetchJobs);
  const host = useHostIndex(enabled ? user : "", fetchShares);
  // A private bot is given a chat in its owner's Personal space, which nobody else can open.
  const personalId =
    activeTeam && teamId && solo && soloData.data?.bots.some((b) => b.canDm) ? solo.id : "";
  const personal = useShares(personalId, user ?? "");
  const value = useTeamShares(teamId, user ?? "", fleet, async () => {
    await Promise.all([host.refresh(), jobs.refresh(), personalId && personal.refresh()]);
  });
  // Take out what a bot queued or started in a chat it has since lost.
  const ended = home.data?.sessionJobs ? jobs.data : undefined;
  useEffect(() => {
    if (!ended || !user || !fleet) return;
    for (const source of fleet.sources) {
      const c = source.connection.transport;
      if (source.indexed || !source.canEdit || !c) continue;
      const machineId = source.host.machineId;
      const work = endedBotWork(
        ended,
        source.agents,
        deliveredTo(user, machineId),
        user,
        machineId,
        noteChanged,
      );
      if (Object.values(work).some((list) => list.length))
        void clearEndedBotWork(
          work,
          async (operation) => (await c.requestAgent(operation, crypto.randomUUID())).outcome,
          noteChanged,
        );
    }
  }, [ended, fleet, user]);
  // A shared chat stays live, and teammates' messages still reach it, while its owner has
  // another team or Personal open: those shares come from the owner's own list.
  const elsewhere = new Map<string, HostShare[]>();
  for (const s of (fleet && user && host.data) || []) {
    if (s.teamId === teamId || s.teamId === personalId) continue;
    elsewhere.set(s.teamId, [...(elsewhere.get(s.teamId) ?? []), s]);
  }
  const project = (s: HostShare) =>
    fleet?.sources
      .find((x) => !x.indexed && x.host.machineId === s.machineId)
      ?.agents.find((a) => a.id === s.sessionId)?.projectId;
  return (
    <SharingContext value={value}>
      {value && fleet && (
        <WatchPublisher teamId={teamId} machineId={fleet.focused} shares={value.shares} />
      )}
      {fleet &&
        user &&
        [...elsewhere].map(([team, shares]) => (
          <WatchPublisher
            key={team}
            elsewhere
            teamId={team}
            machineId={fleet.focused}
            shares={shares.flatMap((s) => {
              const projectId = project(s);
              return projectId ? [{ ...s, hostId: user, revoked: false, projectId }] : [];
            })}
          />
        ))}
      {value && fleet && personal.index && (
        <WatchPublisher
          teamId={personalId}
          machineId={fleet.focused}
          shares={personal.index.shares}
        />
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
                  await Promise.all([
                    host.refresh(),
                    jobs.refresh(),
                    personalId && personal.refresh(),
                  ]);
                },
                async setAccess(s, access) {
                  await api.setShareAccess(s.teamId, s.id, access);
                  apiCache().invalidate("team-room:" + s.teamId + ":" + s.roomId);
                  // Lowering a bot to Can read stops its job; what it queued goes at once.
                  await Promise.all([
                    host.refresh(),
                    jobs.refresh(),
                    value?.refresh?.(),
                    personalId && personal.refresh(),
                  ]);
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
  // Personal has nobody else in it: a chat there goes to a bot, through the same control.
  const personal = !state.activeTeam;
  const space = personal ? state.soloData : state.data;
  const channels = personal ? [] : (space.data?.rooms ?? []).filter((r) => r.kind === "channel");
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
      if (choice) chats.push(choice);
    }
  }
  const changed = (roomId: string) => {
    apiCache().invalidate("team-room:" + teamId + ":" + roomId);
    void space.refresh();
    return Promise.all([refresh(), refreshHost()]);
  };
  const machine = (id: string) => {
    const source = fleet.sources.find((s) => s.host.machineId === id && !s.indexed && s.canEdit);
    const c = source?.connection.transport;
    if (!source || !canWatch(c)) throw new Error("Reconnect your machine and try again.");
    return { source, c };
  };
  const view = space.data;
  const recipients = shareRecipients(
    view,
    personal
      ? null
      : state.solo && state.soloData.data && { id: state.solo.id, bots: state.soloData.data.bots },
    user,
  );
  // The machine's grant names a room, so a person's or a bot's private chat is found first.
  const roomFor = async (to: ShareTo) => {
    if (to.kind === "channel") return to.id;
    const recipient = recipients.find((r) => r.kind === to.kind && r.id === to.id);
    if (!view || !recipient || recipient.unavailable)
      throw new Error("Choose someone who can be given this chat.");
    if (to.kind === "bot")
      return ensureBotRoom(
        recipient.team ?? teamId,
        (recipient.team && state.soloData.data) || view,
        user,
        to.id,
      );
    const direct = view.rooms.find(
      (r) =>
        r.kind === "dm" &&
        !r.bots.length &&
        r.people.length === 2 &&
        r.people.includes(user) &&
        r.people.includes(to.id),
    );
    if (direct) return direct.id;
    return (
      await api.teamCommand(teamId, {
        kind: "room",
        type: "dm",
        name: recipient.name,
        people: [to.id],
        bots: [],
      })
    ).id;
  };
  const publish = async (chat: ShareChoice, to: ShareTo, access: ShareAccess, note: string) => {
    const { machineId, sessionId, projectId, projectName, title, provider, repository } = chat;
    if (
      (to.kind === "channel" && !channels.some((r) => r.id === to.id)) ||
      (chat.roomOnly && (to.kind !== "channel" || to.id !== chat.roomId))
    )
      throw new Error("Choose an available channel.");
    // Only the channel a bot started the chat from threads it under that request.
    const actionId = to.kind === "channel" && to.id === chat.roomId ? chat.actionId : undefined;
    const { c } = machine(machineId);
    const roomId = await roomFor(to);
    const team =
      (to.kind === "bot" && recipients.find((r) => r.kind === "bot" && r.id === to.id)?.team) ||
      teamId;
    const key = JSON.stringify([machineId, sessionId, roomId]);
    if (busy.current.has(key)) throw new Error("This chat is already being shared.");
    busy.current.add(key);
    try {
      const target = { machineId, sessionId, projectId };
      const id = await grantWatch(
        c,
        { ...target, roomId, teamId: team, hostId: user },
        !!state.home.data?.chatActivity,
      );
      const body: StartChatShare = {
        id,
        ...target,
        ...(to.kind === "channel"
          ? { roomId }
          : to.kind === "person"
            ? { userId: to.id, access }
            : { botId: to.id, access }),
        projectName,
        title,
        note,
        ...(provider ? { provider } : {}),
        ...(repository ? { repository } : {}),
        ...(actionId ? { actionId } : {}),
      };
      try {
        const receipt = await api.shareChat(team, body).catch((e) => {
          if (e instanceof ApiNetworkError) return api.shareChat(team, body);
          throw e;
        });
        if (receipt.id !== id) await revokeWatch(c, id).catch(() => undefined);
      } catch (e) {
        if (!(e instanceof ApiNetworkError)) await revokeWatch(c, id).catch(() => undefined);
        throw e;
      } finally {
        if (team !== teamId) {
          apiCache().invalidate("team-room:" + team + ":" + roomId);
          void state.soloData.refresh();
        }
        await changed(roomId);
      }
    } finally {
      busy.current.delete(key);
    }
  };
  const origin = (machine: string, id: string) =>
    JSON.stringify(["concors:fork", user, teamId, machine, id]);
  const value: Sharing = {
    teamId,
    user,
    channels,
    recipients,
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
    refresh: async () => void (await refresh()),
    share: publish,
    async stop(s) {
      await api.stopChatShare(teamId, s.id);
      if (s.machineId) {
        const c = fleet.sources.find((x) => x.host.machineId === s.machineId)?.connection.transport;
        if (canWatch(c)) void revokeWatch(c, s.id).catch(() => undefined);
      }
      await changed(s.roomId);
    },
    async setAccess(s, access) {
      await api.setShareAccess(teamId, s.id, access);
      await changed(s.roomId);
    },
    async steer(s, text) {
      await api.steerChat(teamId, s.id, { id: crypto.randomUUID(), text });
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
      const { source, c } = machine(d.machineId);
      const target = destinations.find((m) => m.id === d.machineId);
      const project = target?.projects.find((p) => p.id === d.projectId);
      if (
        !project ||
        !target?.agents.includes(d.agent) ||
        (s.repository && project.repository?.toLowerCase() !== s.repository.toLowerCase())
      )
        throw new Error("Check the destination project and agent.");
      const title = ("Fork of " + s.title).slice(0, 100);
      const agent = await createShareSession(c, d, title, forkDraft(turns));
      rememberForkOrigin(origin(d.machineId, agent.id), s.id);
      fleet.visit(source.host, { kind: "agent", id: agent.id });
    },
    source(machine, id) {
      const key = forkOrigin(origin(machine, id));
      return shares.find((s) => s.id === key && !s.revoked);
    },
    clone(id) {
      fleet.visit(machine(id).source.host, { kind: "clone" });
    },
  };
  // The phone's bridge does not carry artifacts yet, so it does not offer to save one.
  if (!("saveShareArtifact" in api)) delete value.saveArtifact;
  if (!state.home.data?.chatDiscovery) {
    delete value.saveArtifact;
    value.artifacts = [];
  }
  return value;
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import type { TerminalInfo } from "@concors/protocol";
import { NotificationContext } from "./context";
import { AttentionEngine, type Notice } from "./engine";
import { PhoneAttention, type PhoneReport } from "./phone";
import { claimNotification, getNotificationPreferences } from "./preferences";
import { noticePlace } from "./place";
import { noticeBody } from "./reply";
import { desktopNotice, notificationAccess, openNotificationSettings } from "./platform";
import { errorMessage, firstNotificationProblem, notificationProblem } from "./access";
import { isMac } from "@/shortcuts/bindings";
import { isTauri } from "@/tauri";
import { useTeam } from "@/team/state";
import { Button } from "@/components/ui/button";
import { SidebarCard, SidebarCardPlace } from "@/components/ui/sidebar-card";
import { playAgentSound, unlockAudio } from "./sound";
import { terminalAgentSound } from "./terminal";
import { paneNames } from "@/agents/visible-sessions";
import { forgetTerminalTurn, markFailureSeen, markTerminalTurnSeen } from "@/agents/seen-updates";

interface Problem {
  message: string;
  settings?: boolean;
}

export function NotificationProvider({
  connection,
  onOpen,
  children,
  inAppOnly = false,
  sidebar = true,
  reportToPhone,
}: {
  connection: DaemonConnection | null;
  onOpen: (id: string) => void;
  children: React.ReactNode;
  inAppOnly?: boolean;
  /**
   * Sends this connection's agent events to the person's phone (see phone.ts). Set only for the
   * signed-in desktop app on this computer: every other machine reports its own.
   */
  reportToPhone?: ((report: PhoneReport) => Promise<unknown>) | undefined;
  /**
   * The app shows a notice about notifications themselves ("Notifications are off for Concors")
   * in its sidebar, with `SidebarNotice`. The phone has none, so the notice shows over the page.
   * Agent events get no in-app card anywhere: the banner, the sound, the sidebar's dot and the
   * unread state already say them.
   */
  sidebar?: boolean;
}) {
  const { go, switchWorkspace, activeTeam } = useTeam();
  // Keep listening across page changes. A bot notification follows its stable profile
  // instead of asking the daemon to open the underlying session in a project pane.
  const openBot = useEffectEvent((id: string, workspaceId?: string) => {
    if (activeTeam?.id !== workspaceId) switchWorkspace(workspaceId ?? null);
    go("agent-bot", id);
  });
  const views = useRef(new Map<string, number>());
  const lists = useRef(new Map<string, number>());
  const acknowledge = useRef<() => void>(() => undefined);
  const [problem, setProblem] = useState<Problem | null>(null);
  const view = useCallback((id: string) => {
    views.current.set(id, (views.current.get(id) ?? 0) + 1);
    acknowledge.current();
    return () => {
      const count = views.current.get(id) ?? 0;
      if (count <= 1) views.current.delete(id);
      else views.current.set(id, count - 1);
    };
  }, []);
  const list = useCallback((ids: readonly string[]) => {
    for (const id of ids) lists.current.set(id, (lists.current.get(id) ?? 0) + 1);
    return () => {
      for (const id of ids) {
        const count = lists.current.get(id) ?? 0;
        if (count <= 1) lists.current.delete(id);
        else lists.current.set(id, count - 1);
      }
    };
  }, []);
  useEffect(() => {
    if (!connection) return;
    let disposed = false,
      live = false;
    const closes = new Map<string, { id: string; close: () => void }>();
    const seenRequests = new Set<string>();
    const focused = (id: string) => windowInFront() && views.current.has(id);
    const clear = (id: string) => {
      closes.get(id)?.close();
      closes.delete(id);
    };
    const sound = (kind: Notice["kind"]) => {
      void playAgentSound(kind).catch((cause: unknown) => {
        if (disposed) return;
        // The desktop app plays through the system, so a failure there is about the sound
        // output; only a browser needs a click before it may play audio.
        setProblem({
          message: isTauri()
            ? `The agent sound could not play (${errorMessage(cause, "unknown error")}). Check your sound output, then press Play beside Agent finished in Settings → Notifications.`
            : "Sound could not play. Press Play beside Agent finished in Settings → Notifications to enable audio.",
        });
      });
    };
    const claim = (id: string) =>
      claimNotification(
        `${connection.workspace?.machineId ?? connection.endpoint.url}:${connection.workspace?.epoch ?? ""}`,
        id,
      );
    const phone = reportToPhone
      ? new PhoneAttention({ away: () => !windowInFront(), claim, report: reportToPhone })
      : null;
    const engine = new AttentionEngine({
      focused,
      listed: (id) => windowInFront() && lists.current.has(id),
      preferences: () => ({
        ...getNotificationPreferences(),
        ...(inAppOnly ? { desktop: true } : {}),
      }),
      claim,
      clear,
      sound,
      show: (notice) => {
        const open = () => {
          if (disposed) return;
          const agent = connection.agents.find((a) => a.id === notice.sessionId);
          if (agent?.attention?.id !== notice.id) return;
          if (agent.personalBot) openBot(agent.personalBot.id, agent.personalBot.workspaceId);
          else if (!agent.privateBotHistory) onOpen(notice.sessionId);
          clear(notice.sessionId);
        };
        closes.set(notice.sessionId, { id: notice.id, close: () => undefined });
        if (inAppOnly) return;
        const current = () => !disposed && closes.get(notice.sessionId)?.id === notice.id;
        void noticeBody(connection, notice)
          // The chat may have been opened or sent more work while its reply was read.
          .then((body) => (current() ? desktopNotice({ ...notice, body }, open) : null))
          .then((close) => {
            if (!close) return;
            if (!current()) close();
            else closes.set(notice.sessionId, { id: notice.id, close });
          })
          .catch(async (cause: unknown) => {
            const access = await notificationAccess().catch(() => "unknown" as const);
            if (disposed || !firstNotificationProblem()) return;
            setProblem(
              // Only macOS has a settings page to open; elsewhere the button could not do anything.
              notificationProblem(
                errorMessage(cause, "unknown error"),
                access,
                isTauri() && isMac(),
              ),
            );
          });
      },
    });
    const noteTerminal = (session: TerminalInfo) => {
      if (session.agentActivity === "working" || session.agentActivity === "needs_input")
        forgetTerminalTurn(session.id);
      else if (session.agentActivity === "idle" && focused(session.id))
        markTerminalTurnSeen(session.id);
    };
    const seen = () => {
      if (
        connection.state.status !== "ready" ||
        !connection.workspace ||
        !connection.state.daemon.capabilities?.includes("agent-attention")
      )
        return;
      for (const session of connection.terminals) noteTerminal(session);
      for (const agent of connection.agents) {
        if (agent.status === "failed" && focused(agent.id)) markFailureSeen(agent);
        const attention = agent.attention;
        if (!attention || attention.seen || !focused(agent.id) || seenRequests.has(attention.id))
          continue;
        engine.viewed(agent.id);
        seenRequests.add(attention.id);
        void connection
          .requestAgent(
            { kind: "seen", sessionId: agent.id, attentionId: attention.id },
            crypto.randomUUID(),
          )
          .then(() => {
            seenRequests.delete(attention.id);
          })
          .catch(() => seenRequests.delete(attention.id));
      }
    };
    acknowledge.current = seen;
    const offAgent = connection.onAgent((event) => {
      if (event.type === "agent.item") return;
      const agents = event.type === "agent.list" ? event.agents : [event.agent];
      const names = paneNames(connection.workspace);
      if (event.type === "agent.list") phone?.retain(new Set(agents.map((agent) => agent.id)));
      for (const agent of agents) {
        phone?.observe(agent, live);
        engine.observe(
          // Notifications name an agent the way its renamed pane and the sidebar do.
          { ...agent, name: names.get(agent.id) ?? agent.name },
          live,
          noticePlace(connection.workspace, agent),
        );
      }
      seen();
    });
    const offWorkspace = connection.subscribeWorkspace(() => {
      live = true;
      seen();
    });
    // Agent CLIs in terminals get sounds only; a short settle rides out detection flicker.
    const terminals = new Map(connection.terminals.map((session) => [session.id, session]));
    const terminalSounds = new Map<string, ReturnType<typeof setTimeout>>();
    const offTerminal = connection.onTerminal((event) => {
      if (event.type !== "terminal.state" && event.type !== "terminal.snapshot") return;
      const session = event.session;
      noteTerminal(session);
      const previous = terminals.get(session.id);
      terminals.set(session.id, session);
      if (previous?.agentActivity === session.agentActivity) return;
      clearTimeout(terminalSounds.get(session.id));
      terminalSounds.delete(session.id);
      const kind =
        live && event.type === "terminal.state"
          ? terminalAgentSound(previous, session, focused(session.id))
          : null;
      if (!kind) return;
      terminalSounds.set(
        session.id,
        setTimeout(() => {
          terminalSounds.delete(session.id);
          if (terminals.get(session.id)?.agentActivity !== session.agentActivity) return;
          if (kind === "done" && focused(session.id)) return;
          if (getNotificationPreferences().sound) sound(kind);
        }, 300),
      );
    });
    const stopTerminalSounds = () => {
      for (const timer of terminalSounds.values()) clearTimeout(timer);
      terminalSounds.clear();
    };
    const offState = connection.subscribe((state) => {
      if (state.status !== "ready") {
        live = false;
        engine.suspend();
        phone?.suspend();
        stopTerminalSounds();
      }
    });
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", seen);
    const unlock = () => {
      if (getNotificationPreferences().sound) void unlockAudio().catch(() => undefined);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      disposed = true;
      acknowledge.current = () => undefined;
      engine.dispose();
      phone?.dispose();
      stopTerminalSounds();
      offTerminal();
      offAgent();
      offWorkspace();
      offState();
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", seen);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [connection, onOpen, inAppOnly, reportToPhone]);
  const notice = useMemo(() => ({ problem, dismiss: () => setProblem(null) }), [problem]);
  return (
    <NotificationContext value={{ view, list }}>
      <SidebarNoticeContext value={notice}>{children}</SidebarNoticeContext>
      {!sidebar && problem && (
        <aside
          aria-label="Agent notifications"
          className="fixed top-24 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
        >
          <div role="status" className="rounded-lg ds-glass p-3 text-xs">
            {problem.message}
            <div className="mt-2 flex justify-end gap-2">
              {problem.settings && (
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => void openNotificationSettings().catch(() => undefined)}
                >
                  Open System Settings
                </Button>
              )}
              <Button variant="ghost" size="md" onClick={() => setProblem(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        </aside>
      )}
    </NotificationContext>
  );
}

const SidebarNoticeContext = createContext<{ problem: Problem | null; dismiss: () => void }>({
  problem: null,
  dismiss: () => undefined,
});

/**
 * "Notifications are off for Concors" and the like, as a card in the sidebar's stack.
 */
export function SidebarNotice() {
  const { problem, dismiss } = useContext(SidebarNoticeContext);
  return (
    <SidebarCardPlace show={!!problem}>
      {problem && (
        <SidebarCard
          role="status"
          title={problem.message}
          action={
            problem.settings && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void openNotificationSettings().catch(() => undefined)}
              >
                Open System Settings
              </Button>
            )
          }
          onDismiss={dismiss}
        />
      )}
    </SidebarCardPlace>
  );
}

/** Whether this window is on screen with focus. */
function windowInFront() {
  return document.visibilityState === "visible" && document.hasFocus();
}

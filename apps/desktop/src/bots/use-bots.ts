import { useContext, useEffect, useState } from "react";
import { BOTS_CAPABILITY, type Bot } from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";

/** Whether the connected machine has bots (`bots-v1`). */
export function botsSupported(connection: DaemonConnection | null | undefined): boolean {
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(BOTS_CAPABILITY)
  );
}

/** The machine's bots, Supervisor first; empty on a machine without bots. */
export function useBots(): Bot[] {
  const connection = useContext(TerminalConnectionContext);
  const [replica, setReplica] = useState<{
    connection: DaemonConnection;
    bots: Bot[] | null;
  } | null>(null);
  useEffect(
    () =>
      connection?.onBots((bots) =>
        // A dropped connection clears the list; keep showing it until the machine resyncs.
        setReplica((previous) =>
          bots === null &&
          connection.state.status !== "ready" &&
          previous?.connection === connection
            ? previous
            : { connection, bots },
        ),
      ),
    [connection],
  );
  return (replica?.connection === connection ? replica.bots : null) ?? EMPTY;
}
const EMPTY: Bot[] = [];

/** The bot a chat belongs to, when it belongs to one. */
export function useBotOf(botId: string | undefined): Bot | undefined {
  const bots = useBots();
  return botId ? bots.find((bot) => bot.id === botId) : undefined;
}

/** The name of the bot whose chat sent a prompt, when a bot's chat sent it. */
export function useOriginBot(sessionId: string | undefined): string | undefined {
  const bots = useBots();
  const agents = useAgents();
  if (!sessionId) return undefined;
  const botId = agents.find((agent) => agent.id === sessionId)?.botId;
  return botId ? bots.find((bot) => bot.id === botId)?.name : undefined;
}

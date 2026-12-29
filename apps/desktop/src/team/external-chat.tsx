import { useState } from "react";
import type { TeamRoomView, TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { openExternal } from "@/tauri";
import { ExternalReplies } from "./external-replies";
import { ExternalControl } from "./external-control";
import { useTeam } from "./state";
import { BotSettingsPanel } from "./bot-settings-panel";
import { sharedBot, type ExternalProvider } from "./external-provider";

type Status = TeamRoomView["external"];
function label(status: NonNullable<Status>, provider: ExternalProvider) {
  switch (status.state) {
    case "sending":
      return "Sending…";
    case "disconnected":
      return "Disconnected";
    case "closed":
      return "Session ended. Check Devin for details.";
    case "uncertain":
      return "Delivery unconfirmed. Check the provider before starting new work.";
    case "working":
      return status.detail === "sync_delayed" ? "Sync delayed. Retrying…" : "Working…";
    case "ready":
      if (status.replyState === "off") return "Set up replies in Bot settings";
      if (status.pendingReplies)
        return status.pendingReplies === 1
          ? "Waiting for a reply"
          : "Waiting for " + status.pendingReplies + " replies";
      if (status.replyState === "configured") return "Waiting for the first MCP reply";
      if (status.replyState === "verified") return "Replies connected";
      if (provider === "grok-bot") return "Results in Grok Bot";
      if (status.detail === "waiting_for_approval") return "Approve the next step in Devin";
      if (status.detail === "waiting_for_user") return "Waiting for your reply";
      if (status.detail === "finished") return "Finished";
      return status.sessionUrl ? "Replying may resume billing" : "Billed by Devin";
  }
}

export function ExternalStatus({
  provider,
  status,
}: {
  provider: ExternalProvider;
  status: Status;
}) {
  const link = status?.sessionUrl;
  return (
    <div className="mb-ds-2 flex items-center gap-ds-2 text-xs text-fg-secondary">
      <span role="status" className="min-w-0 flex-1">
        {provider === "devin" ? "Devin" : "Grok Bot"} ·{" "}
        {status ? label(status, provider) : "Connecting…"}
      </span>
      {link?.startsWith("https://app.devin.ai/") && (
        <Button variant="link" size="sm" onClick={() => void openExternal(link)}>
          Open in Devin
        </Button>
      )}
    </div>
  );
}

export function ExternalSettings({
  teamId,
  bot,
  status,
  refresh,
}: {
  teamId: string;
  bot: TeamView["bots"][number];
  status: Status;
  refresh: () => Promise<unknown>;
}) {
  const control = !!useTeam().home.data?.devinControl;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!bot.externalProvider) return null;
  const disconnect = async () => {
    setBusy(true);
    try {
      await api.teamCommand(teamId, { kind: "disconnect_bot", botId: bot.id });
      await refresh();
      setConfirm(false);
    } catch {
      setError("Could not confirm disconnection. Refresh this chat and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      onOpenChange={() => {
        setConfirm(false);
        setError("");
      }}
    >
      <BotSettingsPanel name={bot.name}>
        <div className="grid content-start gap-ds-4 overflow-y-auto p-ds-5 text-ui">
          <h3 className="font-medium">
            {bot.externalProvider === "devin"
              ? status?.replyState
                ? "Devin automation"
                : "Devin session"
              : "Grok Bot routine"}
          </h3>
          <p className="text-fg-secondary">
            {sharedBot(bot)
              ? "You and the teammates it’s shared with can message this bot."
              : "Only you can message this bot."}{" "}
            It uses your provider account and costs no Concors credits.
          </p>
          <ExternalStatus provider={bot.externalProvider} status={status} />
          {status && status.state !== "disconnected" && (
            <>
              {status.replyState && (
                <ExternalReplies
                  key={bot.id}
                  teamId={teamId}
                  botId={bot.id}
                  provider={bot.externalProvider}
                  state={status.replyState}
                  chatAccess={
                    control &&
                    bot.externalProvider === "devin" &&
                    status.control !== "off" &&
                    !sharedBot(bot)
                  }
                  refresh={refresh}
                />
              )}
              {control && bot.externalProvider === "devin" && status.control && (
                <ExternalControl
                  key={bot.id + "-control"}
                  teamId={teamId}
                  botId={bot.id}
                  state={status.control}
                  shared={sharedBot(bot)}
                  replies={!!status.replyState}
                  refresh={refresh}
                />
              )}
              <p className="text-fg-secondary">
                Disconnecting removes saved keys and stops new replies. Work already running or
                billed by the provider can continue.
              </p>
              {confirm ? (
                <div className="flex gap-ds-2">
                  <Button variant="destructive" disabled={busy} onClick={() => void disconnect()}>
                    Confirm disconnect
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button variant="outline" onClick={() => setConfirm(true)}>
                  Disconnect
                </Button>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-status-danger">
              {error}
            </p>
          )}
        </div>
      </BotSettingsPanel>
    </Dialog>
  );
}

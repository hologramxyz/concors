import { useCallback, useRef, useState } from "react";
import { cn } from "cn";
import type { TeamRoomView, TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { openExternal } from "@/tauri";
import { settingsInset } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { ExternalReplies } from "./external-replies";
import { ExternalControl } from "./external-control";
import { useTeam } from "./state";
import { BotHeader } from "./bot-header";
import { botSettingsStack } from "./bot-settings-pane";
import { BotSettingsFade, BotSettingsPanel } from "./bot-settings-panel";
import type { ExternalProvider } from "./external-provider";
import { ShareBotDialog } from "./forms";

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
      if (status.replyState === "off") return "Replies not set up";
      if (status.pendingReplies)
        return status.pendingReplies === 1
          ? "Waiting for a reply"
          : "Waiting for " + status.pendingReplies + " replies";
      if (status.replyState === "configured") return "Send a test message to finish replies";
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
  shared = false,
  onSetUpReplies,
  className = "mb-ds-2",
}: {
  provider: ExternalProvider;
  status: Status;
  /** The reader is a teammate, not the owner, so owner-only steps are not offered. */
  shared?: boolean;
  /** Opens reply setup. Offered to the owner while the bot can be messaged but cannot answer. */
  onSetUpReplies?: (() => void) | undefined;
  /** Its room: by default the gap to the composer below it. */
  className?: string;
}) {
  const link = status?.sessionUrl;
  const needsReplies = !shared && status?.state === "ready" && status.replyState === "off";
  return (
    <div className={cn("flex items-center gap-ds-2 text-xs text-fg-secondary", className)}>
      <span role="status" className="flex min-w-0 flex-1 gap-ds-2">
        {/* The space is for assistive tech and copied text: the gap is what shows. */}
        <span className="shrink-0 text-fg-primary">
          {provider === "devin" ? "Devin" : "Grok Bot"}{" "}
        </span>
        <span className="min-w-0">{status ? label(status, provider) : "Connecting…"}</span>
      </span>
      {needsReplies && onSetUpReplies && (
        <Button variant="outline" size="sm" className="shrink-0" onClick={onSetUpReplies}>
          Set up replies
        </Button>
      )}
      {link?.startsWith("https://app.devin.ai/") && (
        <Button variant="link" size="sm" onClick={() => void openExternal(link)}>
          Open in Devin
        </Button>
      )}
    </div>
  );
}

/** A connected bot's settings opened from outside its chat, which is where its status is read. */
export function ExternalBotSettings({
  teamId,
  bot,
  room = "",
  close,
}: {
  teamId: string;
  bot: TeamView["bots"][number];
  room: string | undefined;
  close: () => void;
}) {
  const { data, resource } = useApiResource(
    "team-room:" + teamId + ":" + room,
    () => api.teamRoom(teamId, room),
    { enabled: !!room },
  );
  const reload = useCallback(async () => {
    resource.invalidate();
    await resource.load(0, true);
  }, [resource]);
  return (
    <ExternalSettings
      teamId={teamId}
      bot={bot}
      status={data?.external}
      started={!!room}
      refresh={reload}
      open
      onOpenChange={(open) => !open && close()}
      trigger={false}
    />
  );
}

export function ExternalSettings({
  teamId,
  bot,
  status,
  started = true,
  refresh,
  open,
  onOpenChange,
  trigger,
}: {
  teamId: string;
  bot: TeamView["bots"][number];
  status: Status;
  /** Off before its first chat, when it has no status to show. */
  started?: boolean;
  refresh: () => Promise<unknown>;
  /** The chat's "Set up replies" opens these settings too, so the chat holds whether they are open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Off in a docked chat, which has no header to hold the Settings button. */
  trigger?: boolean;
}) {
  const control = !!useTeam().home.data?.devinControl;
  const scroller = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const { user, activeTeam, data, home } = useTeam();
  if (!bot.externalProvider) return null;
  const owner = bot.owner === user;
  // Sharing needs teammates, so Personal has none to offer.
  const canShare = owner && activeTeam?.id === teamId;
  const lender = data.data?.members.find((m) => m.id === bot.owner)?.name ?? "a teammate";
  const shared = bot.sharedWith.length;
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
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        setConfirm(false);
        setError("");
      }}
    >
      <BotSettingsPanel name={bot.name} trigger={trigger ?? true} header={<BotHeader bot={bot} />}>
        <BotSettingsFade scroller={scroller}>
          <div ref={scroller} className="overflow-y-auto p-ds-5 text-ui">
            <PageSection
              narrow
              title={
                bot.externalProvider === "devin"
                  ? status?.replyState
                    ? "Devin automation"
                    : "Devin session"
                  : "Grok Bot routine"
              }
              description={
                !owner
                  ? "Shared by " +
                    lender +
                    ". This chat is private to you. Your messages use their provider account and cost no Concors credits."
                  : bot.sharedWithTeam
                    ? "Everyone in the team can message this bot, each in a private chat. It uses your provider account and costs no Concors credits."
                    : shared
                      ? "You and " +
                        shared +
                        (shared === 1 ? " teammate" : " teammates") +
                        " can message this bot, each in a private chat. It uses your provider account and costs no Concors credits."
                      : "Only you can message this bot. It uses your provider account and costs no Concors credits."
              }
              action={
                canShare && (
                  <Button variant="outline" onClick={() => setSharing(true)}>
                    Share with teammates
                  </Button>
                )
              }
            >
              {started && (
                <SettingsCard>
                  <ExternalStatus
                    provider={bot.externalProvider}
                    status={status}
                    shared={!owner}
                    className={settingsInset}
                  />
                </SettingsCard>
              )}
            </PageSection>
            {owner && status && status.state !== "disconnected" && (
              <>
                {status.replyState && (
                  <ExternalReplies
                    key={bot.id}
                    teamId={teamId}
                    botId={bot.id}
                    provider={bot.externalProvider}
                    state={status.replyState}
                    pending={!!status.replySetupPending}
                    prompt={!!home.data?.externalReplySetup}
                    // The bot's own address names it on the approval page; the shared one makes the
                    // person pick, and is all an older server has.
                    signIn={status.replySignIn ?? home.data?.externalReplySignIn}
                    refresh={refresh}
                  />
                )}
                {control && bot.externalProvider === "devin" && status.control && (
                  <ExternalControl
                    key={bot.id + "-control"}
                    teamId={teamId}
                    botId={bot.id}
                    state={status.control}
                    refresh={refresh}
                  />
                )}
                <SettingsCard className="mt-ds-section">
                  <div className={cn("justify-items-start", botSettingsStack)}>
                    <p className="text-fg-secondary">
                      Disconnecting removes saved keys and stops new replies. Work already running
                      or billed by the provider can continue.
                    </p>
                    {confirm ? (
                      <div className="flex gap-ds-2">
                        <Button
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void disconnect()}
                        >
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
                  </div>
                </SettingsCard>
              </>
            )}
            {error && (
              <p role="alert" className="mt-ds-3 text-status-danger">
                {error}
              </p>
            )}
          </div>
        </BotSettingsFade>
      </BotSettingsPanel>
      {sharing && <ShareBotDialog bot={bot} onClose={() => setSharing(false)} />}
    </Dialog>
  );
}

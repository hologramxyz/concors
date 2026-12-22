import { useState } from "react";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { CopyField } from "./copy-field";
import type { ExternalProvider } from "./external-provider";

const instructions =
  "For each Concors webhook, use the top-level message as the task. Keep the original top-level request_id unchanged. When done, call concors_reply once with that request_id and your final answer in text (up to 8000 characters). Do not include credentials or private logs.";

export function ExternalReplies({
  teamId,
  botId,
  provider,
  state,
  refresh,
}: {
  teamId: string;
  botId: string;
  provider: ExternalProvider;
  state: "off" | "configured" | "verified";
  refresh: () => Promise<unknown>;
}) {
  // This component lives inside the settings dialog. Closing it discards the only copy of the key.
  const [key, setKey] = useState<Awaited<ReturnType<typeof api.issueBotReplyKey>>>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const active = state !== "off" || !!key;
  const devin = provider === "devin";
  async function issue() {
    setBusy(true);
    setError(false);
    try {
      setKey(await api.issueBotReplyKey(teamId, botId));
      setConfirm(false);
      void refresh().catch(() => {});
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid min-w-0 gap-ds-3 border-y border-border py-ds-4">
      <h4 className="font-medium">Replies via MCP</h4>
      <p className="text-fg-secondary">
        {state === "verified" ? "A reply has arrived in this chat. " : null}
        This connector can answer each new message once within 24 hours. It can’t read your chats.
      </p>
      {key && (
        <>
          <p className="text-fg-secondary">
            {devin
              ? "Add a remote MCP server to the Devin bot that runs your automation."
              : "In Grok Bot, open Connect apps and add a custom remote MCP connector."}{" "}
            Use the URL below and set the Authorization header. Copy the value before closing
            settings. Keep it out of prompts.
          </p>
          <CopyField label="MCP URL" value={key.url} />
          <CopyField
            key={key.token}
            label="Authorization header"
            value={"Bearer " + key.token}
            secret
          />
        </>
      )}
      {active && (
        <>
          <CopyField
            label={devin ? "Automation instructions" : "Routine instructions"}
            value={instructions}
          />
          <p className="text-fg-secondary">
            Add these instructions to your {devin ? "automation" : "routine"}. Send a test message
            here, then approve the tool in {devin ? "Devin" : "Grok Bot"} if prompted. Provider
            charges may apply.
          </p>
        </>
      )}
      {confirm ? (
        <>
          <p>
            Replacing the key immediately disables the current connector and cancels pending
            replies.
          </p>
          <div className="flex gap-ds-2">
            <Button disabled={busy} variant="destructive" onClick={() => void issue()}>
              Confirm replacement
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <Button
          disabled={busy}
          variant={active ? "outline" : "default"}
          onClick={() => (active ? setConfirm(true) : void issue())}
        >
          {busy ? "Creating key…" : active ? "Replace reply key" : "Create reply key"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-status-danger">
          Couldn’t confirm the new key. Reopen settings and try again.
        </p>
      )}
    </section>
  );
}

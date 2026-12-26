import { useState } from "react";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { CopyField } from "./copy-field";
import type { ExternalProvider } from "./external-provider";

const instructions =
  "Use the webhook’s message as the task. Call concors_reply once with the original top-level request_id and your final answer in text (up to 8000 characters). Omit credentials and private logs.";

export function ExternalReplies({
  teamId,
  botId,
  provider,
  state,
  chatAccess = false,
  refresh,
}: {
  teamId: string;
  botId: string;
  provider: ExternalProvider;
  state: "off" | "configured" | "verified";
  /** A Devin bot whose chat access is not off: this key carries that too, so say so here. */
  chatAccess?: boolean;
  refresh: () => Promise<unknown>;
}) {
  // This component lives inside the settings dialog. Closing it discards the only copy of the key.
  const [issued, setIssued] = useState<{
    key: Awaited<ReturnType<typeof api.issueBotReplyKey>>;
    version: number;
  }>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = state !== "off" || !!issued;
  const devin = provider === "devin";
  async function issue() {
    setBusy(true);
    setError("");
    try {
      const key = await api.issueBotReplyKey(teamId, botId);
      setIssued((previous) => ({ key, version: (previous?.version ?? 0) + 1 }));
      setConfirm(false);
      await refresh().catch(() =>
        setError("Key created. Copy it now, then reopen the chat to refresh the status."),
      );
    } catch {
      setError("Couldn’t confirm the new key. Reopen settings and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid min-w-0 gap-ds-3 border-y border-border-default py-ds-4">
      <h4 className="font-medium">Replies via MCP</h4>
      <p className="text-fg-secondary">
        {state === "verified" ? "A reply has arrived in this chat. " : null}
        This connector can answer each new message once within 24 hours.
        {devin
          ? chatAccess
            ? " With chat access on, this key also lets Devin read, message and start chats in all your projects."
            : null
          : " It can’t read your chats."}
      </p>
      {issued && (
        <>
          <p className="text-fg-secondary">
            {devin
              ? "Add a remote MCP server to the Devin bot that runs your automation."
              : "In Grok Bot, open Connect apps and add a custom remote MCP connector."}{" "}
            Use the URL below and set the Authorization header. Copy the value before closing
            settings. Keep it out of prompts.
          </p>
          <CopyField label="MCP URL" value={issued.key.url} />
          <CopyField
            key={issued.version}
            label="Authorization header"
            value={"Bearer " + issued.key.token}
            secret
          />
        </>
      )}
      {active && (
        <>
          <CopyField
            label={devin ? "Automation instructions" : "Routine instructions"}
            multiline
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
          {error}
        </p>
      )}
    </section>
  );
}

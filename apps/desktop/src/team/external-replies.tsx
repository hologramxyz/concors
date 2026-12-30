import { useEffect, useState } from "react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { copyText } from "@/lib/clipboard";
import { settingsInset } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { useBotSettingsPrimary } from "./bot-settings-pane";
import { CopyField } from "./copy-field";
import { replySteps, signInSteps, type ExternalProvider } from "./external-provider";
import { StepList } from "./step-list";

const instructions =
  "Use the webhook’s message as the task. Call concors_reply once with the original top-level request_id and your final answer in text (up to 8000 characters). Omit credentials and private logs.";

export function ExternalReplies({
  teamId,
  botId,
  provider,
  state,
  pending = false,
  prompt: canPrompt = false,
  signIn,
  refresh,
}: {
  teamId: string;
  botId: string;
  provider: ExternalProvider;
  state: "off" | "configured" | "verified";
  /** A copied prompt's link is still unopened. Once the bot opens it, the prompt is spent. */
  pending?: boolean;
  /** The server can hand the bot its connector from a copied prompt, so no key is pasted. */
  prompt?: boolean;
  /** The connector's address when adding it ends in Concors sign-in, so nothing else is pasted. */
  signIn?: string | undefined;
  refresh: () => Promise<unknown>;
}) {
  const main = useBotSettingsPrimary();
  // This component lives inside the settings dialog. Closing it discards the only copy of the key.
  const [issued, setIssued] = useState<{
    key: Awaited<ReturnType<typeof api.issueBotReplyKey>>;
    version: number;
  }>();
  const [confirm, setConfirm] = useState(false);
  // Which of the two requests is running: only its own button says so.
  const [busy, setBusy] = useState<"prompt" | "key" | false>(false);
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState<{ text: string; copied: boolean; seen: boolean }>();
  const [manual, setManual] = useState(!canPrompt && !signIn);
  // With sign-in on offer, the copied prompt is the first backup rather than the main way.
  const [byPrompt, setByPrompt] = useState(!signIn);
  // Where replies stood when the address was copied: only a first setup can be followed here.
  const [adding, setAdding] = useState<typeof state>();
  // The way the person last started. A connector says nothing about how it was added, so only
  // that way's steps are shown: the others would tick off things that never happened.
  const [via, setVia] = useState<"address" | "prompt" | "key">();
  const active = state !== "off" || !!issued;
  const devin = provider === "devin";
  const name = devin ? "Devin" : "Grok Bot";
  const following = adding === "off" && via === "address";
  const prompted = !!prompt && via === "prompt";
  const waiting =
    (!!prompt && (pending || state !== "verified")) || (following && state !== "verified");
  // The room reported this prompt's link, and now reports none with no connector added: the
  // link ran out unopened. A bot replacing a working connector looks the same either way.
  const expired = !!prompt?.seen && !pending && state === "off";
  if (pending && prompt && !prompt.seen) setPrompt({ ...prompt, seen: true });
  useEffect(() => {
    if (!waiting || (expired && !following)) return;
    // The bot acts outside Concors, so nothing here announces it: ask until a reply lands.
    const timer = setInterval(() => void refresh().catch(() => undefined), 3000);
    return () => clearInterval(timer);
  }, [waiting, expired, following, refresh]);
  async function copyPrompt() {
    setBusy("prompt");
    setError("");
    try {
      const { prompt: text } = await api.createBotReplySetup(teamId, botId);
      const copied = await copyText(text).then(
        () => true,
        () => false,
      );
      // The room has to report the new link before the prompt shows as waiting on it.
      await refresh().catch(() => undefined);
      setPrompt({ text, copied, seen: false });
      setVia("prompt");
    } catch {
      setError("Couldn’t create the prompt. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function issue() {
    setBusy("key");
    setError("");
    try {
      const key = await api.issueBotReplyKey(teamId, botId);
      setIssued((previous) => ({ key, version: (previous?.version ?? 0) + 1 }));
      setConfirm(false);
      setVia("key");
      await refresh().catch(() =>
        setError("Key created. Copy it now, then reopen the chat to refresh the status."),
      );
    } catch {
      setError("Couldn’t create the reply key. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <PageSection
      narrow
      title="Replies via MCP"
      description={
        (state === "verified" ? "A reply has arrived in this chat. " : "") +
        "This connector can answer each new message once within 24 hours." +
        (devin ? "" : " It can’t read your chats.")
      }
    >
      <SettingsCard>
        <div className={cn("grid min-w-0 gap-ds-3", settingsInset)}>
          {signIn && !byPrompt && (
            <>
              <p className="text-fg-secondary">
                {devin
                  ? "Add this address to Devin as a remote MCP server."
                  : "In Grok Bot, open Connect apps and add this address as a custom connector."}{" "}
                {name} sends you to Concors to sign in and approve this bot. You paste no key.
                {state !== "off" && !adding && " Approving replaces the current connector."}
              </p>
              {/* Each bot's address ends in its own id, so it wraps rather than hiding its end. */}
              <CopyField
                label="Connector address"
                value={signIn}
                multiline
                onCopy={() => {
                  setAdding(state);
                  setVia("address");
                }}
              />
              {following && <StepList label="Sign-in setup progress" steps={signInSteps(state)} />}
              {following && state === "verified" && (
                <Notice>Replies are connected. Answers from {name} now show in this chat.</Notice>
              )}
              {canPrompt && (
                <Button
                  variant="link"
                  className="justify-self-start"
                  onClick={() => setByPrompt(true)}
                >
                  Use a prompt instead
                </Button>
              )}
            </>
          )}
          {canPrompt && byPrompt && (
            <>
              {signIn && (
                <Button
                  variant="link"
                  className="justify-self-start"
                  onClick={() => setByPrompt(false)}
                >
                  Use the connector address instead
                </Button>
              )}
              {/* A bot set up again keeps its old connector until it opens the new link. */}
              {prompt && expired && <Notice>This link expired. Copy a new prompt.</Notice>}
              {prompted && !expired && (
                <StepList
                  label="Reply setup progress"
                  steps={replySteps(pending ? "off" : state)}
                />
              )}
              {prompted && !pending && state === "verified" && (
                <Notice>Replies are connected. Answers from {name} now show in this chat.</Notice>
              )}
              {/* Once the bot has used the link, its prompt is left out: the link no longer works. */}
              {prompt && pending && (
                <>
                  <CopyField
                    label="Prompt"
                    value={prompt.text}
                    multiline
                    onCopy={() => setVia("prompt")}
                  />
                  <p className="text-fg-secondary">
                    {prompt.copied ? "Paste it into " + name + "." : "Copy it into " + name + "."}{" "}
                    The link works once and expires in 24 hours; a new prompt replaces it. {name}{" "}
                    may ask you to approve the connector.
                  </p>
                </>
              )}
              {!prompt && (
                <p className="text-fg-secondary">
                  Copy one prompt into {name}. It adds the connector itself, so you paste no key.
                  {state !== "off" && " The current connector works until it does."}
                </p>
              )}
              <Button
                disabled={!!busy}
                variant={state === "off" && (!prompt || expired) && !signIn ? main : "outline"}
                onClick={() => void copyPrompt()}
              >
                {/* A live link's prompt can be copied again above; this one starts a new link. */}
                {busy === "prompt"
                  ? "Creating prompt…"
                  : !prompt
                    ? "Copy prompt"
                    : pending
                      ? "Replace with a new prompt"
                      : "Copy a new prompt"}
              </Button>
            </>
          )}
          {!manual && (byPrompt || !canPrompt) && (
            <Button variant="link" className="justify-self-start" onClick={() => setManual(true)}>
              Add the connector yourself
            </Button>
          )}
          {manual && (
            <ManualKey
              issued={issued}
              active={active}
              devin={devin}
              busy={!!busy}
              creating={busy === "key"}
              confirm={confirm}
              setConfirm={setConfirm}
              issue={() => void issue()}
              primary={!canPrompt && !signIn}
            />
          )}
          {error && (
            <p role="alert" className="text-status-danger">
              {error}
            </p>
          )}
        </div>
      </SettingsCard>
    </PageSection>
  );
}

function ManualKey({
  issued,
  active,
  devin,
  busy,
  creating,
  confirm,
  setConfirm,
  issue,
  primary,
}: {
  issued?: { key: Awaited<ReturnType<typeof api.issueBotReplyKey>>; version: number } | undefined;
  active: boolean;
  devin: boolean;
  busy: boolean;
  creating: boolean;
  confirm: boolean;
  setConfirm: (confirm: boolean) => void;
  issue: () => void;
  primary: boolean;
}) {
  const main = useBotSettingsPrimary();
  return (
    <>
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
            <Button disabled={busy} variant="destructive" onClick={issue}>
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
          variant={active || !primary ? "outline" : main}
          onClick={() => (active ? setConfirm(true) : issue())}
        >
          {creating ? "Creating key…" : active ? "Replace reply key" : "Create reply key"}
        </Button>
      )}
    </>
  );
}

import { cn } from "cn";
import { fieldEdge } from "@/components/ui/field";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import { copyText } from "@/lib/clipboard";
import { useTabVisible } from "@/workspace/tab-visibility";
import type { DaemonConnection } from "@concors/daemon-client";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, ExternalLink, LoaderCircle, X } from "lucide-react";
import {
  agentProviderName,
  type AgentAccount,
  type AgentAccountAction,
  type AgentInfo,
  type ProviderOperation,
  type ProviderStatus,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { openExternal } from "@/tauri/open-external";
import { accountName, agentCli, signsInThroughConcors } from "./account-name";
import { accountChanges } from "./account-requests";
import {
  accountPromptKey,
  dismissAccountPromptForNow,
  setAccountPromptDismissed,
  useAccountPromptDismissed,
} from "./dismissed-account-prompts";
import { invalidateModelCatalogs } from "./model-catalog";

import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Select, SelectOption } from "@/components/ui/select";
export function AgentAccountPrompt({
  agent,
  canEdit,
  onInstallPrompt,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  /** Whether the prompt offers to install the CLI, which explains why the chat could not start. */
  onInstallPrompt?: ((shown: boolean) => void) | undefined;
}) {
  const connection = useContext(TerminalConnectionContext);
  const paneVisible = useContext(PaneVisibilityContext);
  const tabVisible = useTabVisible();
  if (
    !paneVisible ||
    !tabVisible ||
    !connection ||
    connection.state.status !== "ready" ||
    !connection.state.daemon.capabilities?.includes("agent-accounts") ||
    !signsInThroughConcors(agent.engine, agent.provider)
  )
    return null;
  return (
    <AccountPrompt
      key={`${connection.endpoint.url}:${agent.id}`}
      agent={agent}
      canEdit={canEdit}
      connection={connection}
      onInstallPrompt={onInstallPrompt}
    />
  );
}
function AccountPrompt({
  agent,
  canEdit,
  connection,
  onInstallPrompt,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  connection: DaemonConnection;
  onInstallPrompt?: ((shown: boolean) => void) | undefined;
}) {
  const compact = useContext(CompactLayoutContext);
  const dismissalKey = accountPromptKey(
    connection.workspace?.machineId ?? connection.endpoint.url,
    agent.provider,
  );
  const hidden = useAccountPromptDismissed(dismissalKey);
  const [account, setAccount] = useState<AgentAccount | null>(null);
  /** What went wrong with something the user did; a failed check alone is not shown. */
  const [error, setError] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState("");
  const [value, setValue] = useState("");
  const [copied, setCopied] = useState(false);
  const mounted = useRef(true);
  const isDismissed = useRef(hidden);
  const pending = useRef<Promise<void> | null>(null);
  const latest = useRef<AgentAccount | null>(null);
  // Signing in needs the CLI, so a failed account check asks whether it is installed, and a
  // machine without it is offered the install instead. Undefined until a failure asks; null when
  // the daemon can't say. Only failures ask: listing providers holds up the daemon briefly.
  const checksInstall = !!(
    connection.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("provider-settings")
  );
  const [cli, setCli] = useState<ProviderStatus | null | undefined>(
    checksInstall ? undefined : null,
  );
  const [installError, setInstallError] = useState<string | null>(null);
  const latestCli = useRef(cli);
  const failed = useRef(agent.status === "failed");
  useEffect(() => {
    failed.current = agent.status === "failed";
  }, [agent.status]);
  // An expired sign-in still reads as connected, so that read must not end its dismissal.
  const expiredSignIn = useRef(!!agent.signInExpired);
  useEffect(() => {
    expiredSignIn.current = !!agent.signInExpired;
  }, [agent.signInExpired]);
  const request = useCallback(
    async (action: AgentAccountAction, background = false) => {
      if (pending.current && action.type === "read") return;
      // A focus refresh must not disable a button between pointerdown and click,
      // or discard the user's action while that read is in flight.
      while (pending.current) {
        setBusy(true);
        await pending.current;
        if (!mounted.current || (isDismissed.current && action.type !== "cancel")) {
          if (mounted.current) setBusy(false);
          return;
        }
      }
      let complete!: () => void;
      pending.current = new Promise<void>((resolve) => {
        complete = resolve;
      });
      if (!background) setBusy(true);
      if (action.type !== "read") setError(null);
      try {
        const result = await connection.requestAgent(
          { kind: "account", sessionId: agent.id, action },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        const next = result.outcome.account;
        if (!next) throw new Error("This machine needs a daemon update to connect accounts here.");
        if (!mounted.current || isDismissed.current) {
          // Only a dismissal abandons the sign-in. A prompt that merely left the screen picks the
          // pending code up again from the daemon when it comes back.
          if (isDismissed.current && next.challenge)
            void connection
              .requestAgent(
                {
                  kind: "account",
                  sessionId: agent.id,
                  action: { type: "cancel", flowId: next.challenge.flowId },
                },
                crypto.randomUUID(),
              )
              .catch(() => undefined);
          return;
        }
        if (
          action.type === "read" &&
          latest.current?.status === "pending" &&
          next.status === "disconnected" &&
          !next.message
        )
          next.message = "Sign-in expired or was cancelled. Try again.";
        if (next.status === "connected" && latest.current && latest.current.status !== "connected")
          invalidateModelCatalogs(connection);
        latest.current = next;
        setAccount(next);
        if (action.type === "read") setCheckFailed(false);
        if (action.type === "complete" || next.status === "connected") setValue("");
      } catch (cause) {
        if (!mounted.current || isDismissed.current) {
          // Nothing to show.
        } else if (action.type === "read") setCheckFailed(true);
        else setError(cause instanceof Error ? cause.message : "Could not connect account");
      } finally {
        pending.current = null;
        complete();
        if (mounted.current) {
          setBusy(false);
          if (action.type === "complete") setValue("");
        }
      }
    },
    [connection, agent.id],
  );
  useEffect(() => {
    mounted.current = true;
    // Switching tabs or covering the pane unmounts the prompt while the user is entering the code
    // in their browser, so leaving the screen keeps the sign-in running. The daemon ends it when it
    // expires or the connection closes.
    return () => {
      mounted.current = false;
    };
  }, []);
  // Whichever pane it was dismissed in, this one's unfinished sign-in ends with it. A dismissal
  // never signs out an existing account.
  useEffect(() => {
    isDismissed.current = hidden;
    if (!hidden) return;
    const challenge = latest.current?.challenge;
    if (challenge) void request({ type: "cancel", flowId: challenge.flowId });
    setValue("");
  }, [hidden, request]);
  const cliId = agentCli(agent);
  const provider = useCallback(
    async (operation: ProviderOperation) => {
      const result = await connection.requestProvider(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      const next = result.outcome.providers.find((p) => p.id === cliId) ?? null;
      const before = latestCli.current;
      latestCli.current = next;
      if (!mounted.current) return;
      setCli(next);
      if (before && !before.installed && next?.installed) {
        // What was dismissed was the install, which is done; signing in is a different question.
        setAccountPromptDismissed(dismissalKey, false);
        setInstallError(null);
        invalidateModelCatalogs(connection);
        void request({ type: "read" });
        // The chat failed to start without the CLI; resuming clears that error and
        // delivers anything that was queued meanwhile.
        if (failed.current)
          void connection
            .requestAgent(
              { kind: "queue-pause", sessionId: agent.id, paused: false },
              crypto.randomUUID(),
            )
            .catch(() => undefined);
      }
    },
    [connection, agent.id, cliId, dismissalKey, request],
  );
  const listing = useRef(false);
  const checkInstall = useCallback(() => {
    if (!checksInstall || listing.current) return;
    listing.current = true;
    void provider({ kind: "list" })
      .catch(() => {
        // Without an answer, fall back to the account check alone.
        if (latestCli.current !== undefined || !mounted.current) return;
        latestCli.current = null;
        setCli(null);
      })
      .finally(() => {
        listing.current = false;
      });
  }, [checksInstall, provider]);
  const troubled = !!error || checkFailed;
  useEffect(() => {
    if (troubled && cli === undefined) checkInstall();
  }, [troubled, cli, checkInstall]);
  const installing = cli?.installStatus === "installing";
  useEffect(() => {
    if (hidden || !installing) return;
    const timer = setInterval(checkInstall, 2000);
    return () => clearInterval(timer);
  }, [hidden, installing, checkInstall]);
  useEffect(() => {
    if (hidden || !canEdit) return;
    void Promise.resolve().then(() => {
      if (mounted.current && !isDismissed.current) void request({ type: "read" });
    });
    const check = () => {
      if (latestCli.current?.installed === false) checkInstall();
      if (!latest.current?.challenge) void request({ type: "read" }, true);
    };
    window.addEventListener("focus", check);
    accountChanges.addEventListener("change", check);
    return () => {
      window.removeEventListener("focus", check);
      accountChanges.removeEventListener("change", check);
    };
  }, [hidden, canEdit, request, checkInstall]);
  // Dismissed, it asks nothing but keeps watching. A sign-in made outside the app, such as in a
  // terminal, ends the dismissal as the app's own sign-in dialog does, so a login that later expires
  // brings the prompt back. A CLI installed meanwhile still resumes the chat that needed it.
  useEffect(() => {
    if (!hidden || !canEdit) return;
    const check = () => {
      if (latestCli.current?.installed === false) checkInstall();
      void connection
        .requestAgent(
          { kind: "account", sessionId: agent.id, action: { type: "read" } },
          crypto.randomUUID(),
        )
        .then(
          ({ outcome }) => {
            if (
              outcome.status !== "error" &&
              outcome.account?.status === "connected" &&
              !expiredSignIn.current
            )
              setAccountPromptDismissed(dismissalKey, false);
          },
          () => undefined,
        );
    };
    check();
    window.addEventListener("focus", check);
    accountChanges.addEventListener("change", check);
    return () => {
      window.removeEventListener("focus", check);
      accountChanges.removeEventListener("change", check);
    };
  }, [hidden, canEdit, connection, agent.id, dismissalKey, checkInstall]);
  useEffect(() => {
    if (hidden || account?.status !== "pending") return;
    const timer = setInterval(() => void request({ type: "read" }), 2000);
    return () => clearInterval(timer);
  }, [hidden, account?.status, request]);
  const hide = () => setAccountPromptDismissed(dismissalKey, true);
  // While the CLI is missing, or a failed check is still asking, the chat's start error is noise.
  const installPrompt =
    canEdit && !hidden && (cli ? !cli.installed : cli === undefined && troubled);
  useEffect(() => {
    onInstallPrompt?.(installPrompt);
  }, [installPrompt, onInstallPrompt]);
  useEffect(() => () => onInstallPrompt?.(false), [onInstallPrompt]);
  if (!canEdit) return null;
  if (hidden) return null;
  // A failed check may only mean the CLI is missing; wait to know before showing it.
  if (cli === undefined && troubled) return null;
  const label = agent.providerLabel ?? agentProviderName(agent.provider);
  if (cli && !cli.installed) {
    const failure = installError ?? (cli.installStatus === "failed" ? cli.error : undefined);
    return (
      <section
        aria-label={`${label} installation`}
        className="rounded-xl border bg-muted/50 p-3 text-sm"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium">Install {cli.label}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {cli.canInstall
                ? `Concors can install ${cli.label} on this machine for you. It takes about a minute.`
                : `Install ${cli.label} on this machine using its guide, then come back here.`}
            </p>
          </div>
          {/* One title line tall, so the larger button centres on that line. */}
          <div className="flex h-lh items-center">
            <SidebarTooltip place="above" content="Dismiss">
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground"
                aria-label="Dismiss installation"
                onClick={() => dismissAccountPromptForNow(dismissalKey)}
              >
                <X className="size-ds-icon-sm" />
              </Button>
            </SidebarTooltip>
          </div>
        </div>
        {failure && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {failure}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {cli.canInstall && (
            <Button
              variant="outline"
              disabled={installing}
              onClick={() => {
                setInstallError(null);
                void provider({ kind: "install", id: cli.id }).catch((cause: unknown) => {
                  if (mounted.current)
                    setInstallError(
                      cause instanceof Error ? cause.message : `Could not install ${cli.label}`,
                    );
                });
              }}
            >
              {installing ? <LoaderCircle className="animate-spin" /> : <Download />}
              {installing ? "Installing…" : `Install ${cli.label}`}
            </Button>
          )}
          {cli.installLink && (
            <Button
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => {
                if (cli.installLink)
                  void openExternal(cli.installLink).catch(() =>
                    setInstallError("Could not open the installation guide."),
                  );
              }}
            >
              Installation guide
              <ExternalLink className="size-ds-icon-xs" />
            </Button>
          )}
        </div>
      </section>
    );
  }
  // Only a finished check that found no account, or a sign-in under way, asks to connect one. A
  // check still running or one that failed is no evidence either way; the next focus checks again.
  // An account the provider refused during the chat's last turn (an expired sign-in) asks to sign
  // in again, though the machine still reports it as signed in.
  const expired = !!agent.signInExpired && account?.status === "connected";
  if (!account || account.status === "unknown" || (account.status === "connected" && !expired))
    return null;
  const methods = account?.methods ?? [];
  const selected = methods.find((m) => m.id === method) ?? methods[0];
  const challenge = account?.challenge;
  return (
    <section
      aria-label={`${label} account connection`}
      className={`account-prompt rounded-xl border bg-muted/50 text-sm ${compact ? "p-ds-3" : "ds-composer-pad"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            {expired ? "Sign in to your " : "Connect your "}
            {accountName(agent.engine ?? agent.provider, "model provider", agent.provider)} account
            {expired ? " again" : ""}
          </p>
          <p className="account-prompt-body mt-0.5 text-xs text-muted-foreground">
            {expired
              ? "Your sign-in on this machine expired."
              : "Use your account on this machine."}
          </p>
        </div>
        {/* One title line tall, so the larger button centres on that line. */}
        <div className="flex h-lh items-center">
          <SidebarTooltip place="above" content="Dismiss">
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              aria-label="Dismiss account connection"
              onClick={hide}
            >
              <X className="size-ds-icon-sm" />
            </Button>
          </SidebarTooltip>
        </div>
      </div>
      {(error || account?.message) && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error ?? account?.message}
        </p>
      )}
      {challenge ? (
        <div className="mt-3 space-y-2">
          {challenge.instructions && (
            <p className="text-xs text-muted-foreground">{challenge.instructions}</p>
          )}
          {challenge.code && (
            <div className="flex items-center gap-2">
              <code className="rounded border bg-background px-3 py-2 text-base tracking-wider">
                {challenge.code}
              </code>
              <Button
                variant="outline"
                size="icon"
                aria-label="Copy sign-in code"
                onClick={() => {
                  if (challenge.code)
                    void copyText(challenge.code).then(
                      () => {
                        setCopied(true);
                        setError(null);
                      },
                      () => {
                        setCopied(false);
                        setError("Could not copy. Select the code and copy it manually.");
                      },
                    );
                }}
              >
                {copied ? (
                  <Check className="size-ds-icon-xs" />
                ) : (
                  <Copy className="size-ds-icon-xs" />
                )}
              </Button>
            </div>
          )}
          {challenge.url && (
            <Button
              variant="outline"
              onClick={() => {
                // The sign-in page asks for the code, so have it on the clipboard there.
                if (challenge.code)
                  void copyText(challenge.code).then(
                    () => setCopied(true),
                    () => undefined,
                  );
                if (challenge.url)
                  void openExternal(challenge.url).catch(() =>
                    setError("Could not open sign-in. Try again."),
                  );
              }}
            >
              Open sign-in page
              <ExternalLink className="size-ds-icon-xs" />
            </Button>
          )}
          {challenge.input && (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (value.trim())
                  void request({ type: "complete", flowId: challenge.flowId, value: value.trim() });
              }}
            >
              <input
                className={cn(
                  fieldEdge,
                  "min-w-0 flex-1 rounded-ds-sm px-2 py-1.5 text-xs outline-none",
                )}
                type="password"
                autoComplete="off"
                spellCheck={false}
                aria-label={
                  challenge.input === "api-key" ? "Provider API key" : "Authorization code"
                }
                placeholder={
                  challenge.input === "api-key" ? "Paste your API key" : "Paste authorization code"
                }
                value={value}
                onChange={(e) => setValue(e.target.value)}
                disabled={busy}
                maxLength={8192}
              />
              <Button variant="outline" type="submit" disabled={busy || !value.trim()}>
                Connect
              </Button>
            </form>
          )}
          <div className="flex items-center justify-between gap-2">
            {(!challenge.input || busy) && (
              <span
                role="status"
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <LoaderCircle className="size-ds-icon-xs animate-spin" />
                {challenge.input ? "Working…" : "Waiting for sign-in…"}
              </span>
            )}
            <Button
              className="ml-auto"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setValue("");
                void request({ type: "cancel", flowId: challenge.flowId });
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {methods.length > 1 && (
            <Select
              aria-label="Account sign-in method"
              className="max-w-full"
              value={selected?.id ?? ""}
              onValueChange={setMethod}
              disabled={busy}
            >
              {methods.map((m) => (
                <SelectOption key={m.id} value={m.id}>
                  {m.label}
                </SelectOption>
              ))}
            </Select>
          )}
          {selected && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setCopied(false);
                void request({ type: "start", methodId: selected.id });
              }}
            >
              {busy
                ? "Connecting…"
                : selected.kind === "api-key"
                  ? "Add API key"
                  : methods.length === 1
                    ? selected.label
                    : "Connect account"}
            </Button>
          )}
          {!selected && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void request({ type: "read" })}
            >
              {busy ? "Checking account…" : "Check account"}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

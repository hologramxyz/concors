import { useState } from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import type { ProviderStatus } from "@concors/protocol";
import { AccountConnectDialog } from "@/agents/account-connect-dialog";
import { localSignIns, useMachineAccount } from "@/agents/machine-account";
import { ProviderIcon } from "@/agents/provider-icon";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { settingsRow } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";

export function LocalAgentAccounts({
  connection,
  providers,
}: {
  connection: DaemonConnection;
  providers: ProviderStatus[];
}) {
  const local = localSignIns(providers);
  if (!local.length) return null;
  return (
    <PageSection
      title="On this computer"
      description="Bots running here use your provider account or API key. No Concors credits are used."
    >
      <SettingsCard>
        {local.map((provider) => (
          <LocalSignIn key={provider.id} provider={provider} connection={connection} />
        ))}
      </SettingsCard>
    </PageSection>
  );
}

function LocalSignIn({
  provider,
  connection,
}: {
  provider: ProviderStatus;
  connection: DaemonConnection;
}) {
  const account = useMachineAccount(connection, provider.id);
  const [connecting, setConnecting] = useState(false);
  const status =
    account === undefined
      ? "Checking…"
      : account?.status === "connected"
        ? "Signed in"
        : account?.status === "pending"
          ? "Signing in…"
          : account?.status === "disconnected"
            ? "Not signed in"
            : "Sign-in unknown";
  return (
    <div className={cn(settingsRow, "text-ui")}>
      <ProviderIcon provider={provider.id} />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{provider.label}</div>
        {account?.status === "connected" && account.label && (
          <div className="text-xs text-fg-secondary">{account.label}</div>
        )}
      </div>
      {account?.status === "disconnected" && account.methods.length ? (
        <Button
          size="md"
          variant="secondary"
          aria-label={`Sign in to ${provider.label}`}
          onClick={() => setConnecting(true)}
        >
          Sign in
        </Button>
      ) : (
        <span className="text-xs text-fg-secondary">{status}</span>
      )}
      {connecting && (
        <AccountConnectDialog
          connection={connection}
          provider={provider}
          onClose={() => setConnecting(false)}
        />
      )}
    </div>
  );
}

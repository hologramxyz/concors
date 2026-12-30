import { GitHubIcon } from "./icon";
import { RefreshCw } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { settingsInset } from "@/views/settings-classes";
import { SettingsCard } from "@/views/settings-primitives";
import type { useGitHub } from "./use-github";

const row = cn(settingsInset, "grid gap-ds-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center");

/** In line with the name beside the icon. */
const underName = "pl-[calc(var(--spacing)*5+var(--ds-space-3))]";

export function GitHubConnection({ github }: { readonly github: ReturnType<typeof useGitHub> }) {
  const { status, accounts, error, busy, waiting } = github;
  const identityConnected = status?.identityConnected ?? false;
  return (
    <div role="group" aria-label="GitHub integration">
      <SettingsCard>
        <div data-github-row className={row}>
          <div className="flex min-w-0 items-center gap-ds-3">
            <GitHubIcon className="size-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-ui font-medium">
                  GitHub
                  {status?.connected && (
                    <span className="min-w-0 font-normal break-all text-muted-foreground">
                      {status.login}
                    </span>
                  )}
                </p>
                {(status?.connected || identityConnected) && (
                  <Badge variant="secondary">Connected</Badge>
                )}
              </div>
              {/* Connected says so in its badge; there is only more to say when it needs doing. */}
              {!(status?.connected && accounts?.length !== 0) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {!status
                    ? error
                      ? "Could not check connection."
                      : "Checking connection…"
                    : !status.configured
                      ? "GitHub integration is not available yet."
                      : status.connected
                        ? "GitHub connected. Choose an account or organization to access its repositories."
                        : identityConnected
                          ? "Connected for sign-in. Enable repository access to use private repositories on your VPSs."
                          : "Connect GitHub, then choose your accounts and repositories."}
                </p>
              )}
            </div>
          </div>
          <div
            data-github-refresh-only={(!status?.configured && !status?.connected) || undefined}
            className={cn(
              "flex flex-wrap items-center gap-2 md:justify-end",
              status?.connected && cn(underName, "md:pl-0"),
            )}
          >
            {status?.configured && (
              <Button
                type="button"
                size="md"
                variant={status.connected ? "outline" : "default"}
                disabled={busy}
                onClick={() => void github.connect()}
              >
                {status.connected
                  ? "Reconnect"
                  : identityConnected
                    ? "Enable repository access"
                    : "Connect GitHub"}
              </Button>
            )}
            {status?.connected && (
              <Button
                type="button"
                size="md"
                variant="ghost"
                disabled={busy}
                onClick={() => void github.disconnect()}
              >
                Disconnect
              </Button>
            )}
            <SidebarTooltip place="above" content="Refresh GitHub">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Refresh GitHub"
                onClick={github.refresh}
              >
                <RefreshCw className="size-ds-icon-sm" />
              </Button>
            </SidebarTooltip>
          </div>
        </div>
        {status?.connected && (
          <div className={row}>
            <div className={cn("min-w-0", underName)}>
              <p className="text-ui font-medium">Repository access</p>
              {accounts === null ? (
                <p className="mt-0.5 text-xs text-muted-foreground">Loading accounts…</p>
              ) : accounts.length > 0 ? (
                <div
                  className="mt-ds-1 flex flex-wrap gap-2"
                  aria-label="Accounts with repository access"
                >
                  {accounts.map((account) => (
                    <Badge key={account.id} variant="secondary">
                      {account.login}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
            <div className={cn(underName, "md:pl-0")}>
              <Button
                type="button"
                size="md"
                variant="outline"
                onClick={() => void github.manage()}
              >
                Add account or organization
              </Button>
            </div>
          </div>
        )}
      </SettingsCard>
      {waiting && (
        <p role="status" className="mt-ds-2 text-xs text-muted-foreground">
          {status?.connected
            ? "Choose repository access on GitHub, then return here. "
            : "Finish connecting in GitHub, then choose repository access. "}
          {github.authorizeUrl && (
            <a
              className="underline underline-offset-4"
              href={github.authorizeUrl}
              target="_blank"
              rel="noreferrer"
            >
              Continue on GitHub
            </a>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-ds-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

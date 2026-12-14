import { ProvidersSettings } from "@/settings/providers-settings";
import { SubscriptionsSettings } from "@/settings/subscriptions-settings";
import { useLayoutEffect, useRef, useState } from "react";
import type { ConnectionState } from "@concors/daemon-client";
import type { MobileState } from "@concors/client-core";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SettingsView } from "@/views/settings-view";
import { SETTINGS_NAV_GROUPS, type SettingsPage } from "@/settings/navigation";
import { Section } from "@/views/settings-primitives";
import { Button } from "@/components/ui/button";
import { hostAction } from "./bridge";
import { NotificationSettings } from "@/notifications/settings";
import { MachinesSettings } from "./machines-settings";
import { MobileSelect } from "./select";
import { AppearanceSettings } from "@/settings/appearance-settings";
import { ShortcutSettings } from "@/settings/shortcut-settings";
import { AboutSettings } from "@/settings/about-settings";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { SettingsCard } from "@/views/settings-primitives";

export function SettingsDrawer({
  open,
  onOpenChange,
  host,
  connectionState,
  page,
  onPageChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  host: MobileState;
  connectionState: ConnectionState;
  page: SettingsPage;
  onPageChange(page: SettingsPage): void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [page]);
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update settings");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="mobile-settings-drawer">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription className="sr-only">
            {host.direct
              ? "Your connected desktop and this device."
              : "Your account and this device."}
          </DialogDescription>
        </DialogHeader>
        <MobileSelect
          label="Settings section"
          presentation="sheet"
          value={page}
          onValueChange={(value) => onPageChange(value as SettingsPage)}
          groups={SETTINGS_NAV_GROUPS.map((group) => ({
            label: group.label,
            options: [
              ...group.items
                .filter((item) => item.page !== "billing")
                .filter(
                  (item) =>
                    host.me?.user.teamPilot || (item.page !== "team" && item.page !== "usage"),
                )
                .filter(
                  (item) =>
                    !host.direct ||
                    [
                      "appearance",
                      "shortcuts",
                      "about",
                      "subscriptions",
                      "machines",
                      "account",
                      "schedules",
                      "webhooks",
                    ].includes(item.page),
                )
                .map(({ page, label, icon: Icon }) => ({
                  value: page,
                  label,
                  icon: <Icon />,
                })),
            ],
          })).filter((group) => group.options.length)}
        />
        <div ref={body} className="mobile-settings-body">
          {error && (
            <p role="alert" className="px-4 text-sm text-destructive">
              {error}
            </p>
          )}
          {host.demo && (
            <p className="px-4 text-xs text-muted-foreground">
              Demo. Account actions are simulated.
            </p>
          )}
          {page === "machines" ? (
            <MachinesSettings
              host={host}
              connection={{
                endpoint: null,
                endpointLabel: host.endpointLabel,
                state: connectionState,
              }}
              onConnected={() => onOpenChange(false)}
            />
          ) : page === "providers" ? (
            <div className="p-4">
              <ProvidersSettings />
            </div>
          ) : page === "subscriptions" ? (
            <div className="p-4">
              <SubscriptionsSettings />
            </div>
          ) : page === "shortcuts" ? (
            <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
              <ShortcutSettings />
            </div>
          ) : host.direct ? (
            <div className="space-y-5 p-4">
              {page === "appearance" ? (
                <AppearanceSettings
                  theme={host.preferences.theme}
                  cornerStyle={host.preferences.corners}
                  onSetTheme={(theme) =>
                    void run(() =>
                      hostAction({
                        kind: "preferences",
                        preferences: { ...host.preferences, theme },
                      }),
                    )
                  }
                  onSetCornerStyle={(corners) =>
                    void run(() =>
                      hostAction({
                        kind: "preferences",
                        preferences: { ...host.preferences, corners },
                      }),
                    )
                  }
                />
              ) : (
                <AboutSettings
                  apiUrl={host.apiUrl}
                  {...(host.app
                    ? { clientVersion: host.app.version, buildVersion: host.app.build }
                    : {})}
                />
              )}
            </div>
          ) : page === "notifications" ? (
            <div className="p-4">
              <NotificationSettings
                native
                onSetSound={async (sound) => {
                  await hostAction({
                    kind: "preferences",
                    preferences: { ...host.preferences, sound },
                  });
                }}
              >
                {/* Where desktop has its banners: the phone's own notifications. */}
                <div className="p-4">
                  <label className="mobile-tap-target flex items-center justify-between gap-6">
                    <span className="text-sm font-medium">Push notifications</span>
                    <input
                      type="checkbox"
                      className="mobile-setting-toggle"
                      aria-label="Push notifications"
                      checked={host.pushEnabled}
                      disabled={busy || !host.capabilities.pushNotifications}
                      onChange={(event) =>
                        void run(() => hostAction({ kind: "push", enabled: event.target.checked }))
                      }
                    />
                  </label>
                  {!host.capabilities.pushNotifications && (
                    <p className="mt-3 text-xs text-muted-foreground">
                      {host.app?.personalTeam
                        ? "Push notifications are disabled in this free Personal Team build."
                        : "Push delivery is not available on this server yet."}
                    </p>
                  )}
                </div>
              </NotificationSettings>
            </div>
          ) : host.me ? (
            <SettingsView
              page={page === "billing" ? "account" : page}
              apiUrl={host.apiUrl}
              {...(host.app
                ? { clientVersion: host.app.version, buildVersion: host.app.build }
                : {})}
              theme={host.preferences.theme}
              cornerStyle={host.preferences.corners}
              onSetTheme={(theme) =>
                void run(() =>
                  hostAction({ kind: "preferences", preferences: { ...host.preferences, theme } }),
                )
              }
              onSetCornerStyle={(corners) =>
                void run(() =>
                  hostAction({
                    kind: "preferences",
                    preferences: { ...host.preferences, corners },
                  }),
                )
              }
              auth={{ status: "signed-in", ...host.me, organizations: host.organizations }}
              onSetActiveOrganization={(organizationId) =>
                hostAction({ kind: "switch-organization", organizationId })
              }
            />
          ) : null}
          {page === "account" && (
            <div className="px-4 pb-4">
              <Section title="Help and privacy">
                <SettingsCard className="mobile-settings-links divide-y">
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void run(() => hostAction({ kind: "report-content" }))}
                  >
                    Report content or a problem
                    <ChevronRight aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(() => hostAction({ kind: "open-url", url: host.supportUrl }))
                    }
                  >
                    Support
                    <ArrowUpRight aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(() => hostAction({ kind: "open-url", url: host.privacyUrl }))
                    }
                  >
                    Privacy policy
                    <ArrowUpRight aria-hidden="true" />
                  </Button>
                </SettingsCard>
              </Section>
              {host.teamSharing !== undefined && (
                <Section
                  title="Team bot sharing"
                  description="Team bots use OpenRouter and the selected AI providers. This permission applies to this session, including when no machine is connected."
                >
                  <p className="py-3 text-sm text-muted-foreground">
                    {host.teamSharing ? "Sharing is allowed." : "Sharing is off."} Pause or delete
                    saved schedules and webhooks in Bot settings to stop them running on the server.
                  </p>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        hostAction({
                          kind: "team-sharing",
                          action: host.teamSharing ? "withdraw" : "review",
                        }),
                      )
                    }
                  >
                    {host.teamSharing ? "Withdraw team bot permission" : "Review team bot sharing"}
                  </Button>
                </Section>
              )}
              {host.aiSharing !== undefined && (
                <Section
                  title="AI data sharing"
                  description="Agent requests can share prompts, code, attachments and tool context with the configured AI services. Your choice is saved on this device for this account and machine. Changes to the configured services require permission again."
                >
                  <p className="py-3 text-sm text-muted-foreground">
                    {host.aiSharing === "allowed"
                      ? "You have allowed sharing with this machine’s configured services. Agents need it: withdrawing asks again right away."
                      : "Not allowed yet. Agents on this machine need it to work from this iPhone."}{" "}
                    Work already running on your machine continues until you stop it there.
                  </p>
                  <div className="flex flex-wrap gap-3 pb-3">
                    {host.aiSharing === "allowed" ? (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void run(() => hostAction({ kind: "ai-sharing", action: "withdraw" }))
                        }
                      >
                        Withdraw permission
                      </Button>
                    ) : (
                      // Straight to the permission screen, from here.
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run(() => hostAction({ kind: "ai-sharing", action: "review" }))
                        }
                      >
                        Allow AI sharing
                      </Button>
                    )}
                  </div>
                </Section>
              )}
              {!host.direct && (
                <Section
                  title="Delete account"
                  description="Review affected organizations, machines and billing, then verify your identity before confirming permanent deletion."
                >
                  {!host.capabilities.accountDeletion ? (
                    <p className="py-3 text-sm text-muted-foreground">
                      Account deletion is not available on this server yet.
                    </p>
                  ) : (
                    <Button
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void run(() => hostAction({ kind: "delete-account" }))}
                    >
                      Delete my account
                    </Button>
                  )}
                </Section>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

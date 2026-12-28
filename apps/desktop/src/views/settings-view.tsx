import { EmptyState } from "@/components/ui/empty-state";
import { ProvidersSettings } from "@/settings/providers-settings";
import { McpSettings } from "@/settings/mcp-settings";
import { PluginsSettings } from "@/settings/plugins-settings";
import {
  SubscriptionsSettings,
  type SubscriptionsSettingsProps,
} from "@/settings/subscriptions-settings";
import { NotificationSettings } from "@/notifications/settings";
import { useContext, type ReactNode } from "react";
import { MachineChoices, type CloudSetup } from "@/machines/guest-machines";
import { UserRound } from "lucide-react";

import { activeOrganization, type SignedInAuth } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { Section } from "@/views/settings-primitives";
import { AccountSettings } from "@/settings/account-settings";
import { MachinesView, type MachinesViewProps } from "@/machines/machines-view";
import { AboutSettings } from "@/settings/about-settings";
import { AppearanceSettings } from "@/settings/appearance-settings";
import { BillingSection } from "@/settings/billing-section";
import type { SettingsPage } from "@/settings/navigation";
import { SshKeysSection } from "@/settings/ssh-keys-section";
import { ShortcutSettings } from "@/settings/shortcut-settings";
import { UsageSettings } from "@/team/usage";
import { TeamSettings } from "@/team/forms";
import { TeamContext } from "@/team/state";
import type { ThemePreference } from "@/theme/use-theme";
import type { CornerStyle } from "@/theme/use-corner-style";

interface SettingsViewProps {
  readonly page: SettingsPage;
  readonly machineBilling?: boolean;
  readonly machines?: Omit<MachinesViewProps, "auth">;
  readonly subscriptions?: Omit<SubscriptionsSettingsProps, "auth">;
  readonly apiUrl?: string;
  readonly clientVersion?: string;
  readonly buildVersion?: string | null;
  readonly theme: ThemePreference;
  readonly onSetTheme: (theme: ThemePreference) => void;
  readonly cornerStyle: CornerStyle;
  readonly onSetCornerStyle: (style: CornerStyle) => void;
  /** Null for a guest; pages that need an account offer sign-in instead. */
  readonly auth: SignedInAuth | null;
  /** Only a guest can reach it, and the phone app has no guests. */
  readonly onSignIn?: () => void;
  readonly onCloudSignIn?: (choice: CloudSetup) => void;
  readonly onOpenLocalFolder?: () => void;
  readonly onSetActiveOrganization: (organizationId: string) => unknown;
}

/** A settings page that means nothing without an account says why, and offers one. */
function SignInRequired({
  page,
  onSignIn,
  ...state
}: {
  page: string;
  icon: ReactNode;
  title: string;
  description: string;
  onSignIn: (() => void) | undefined;
}) {
  return (
    <Section title={page}>
      <EmptyState
        {...state}
        action={
          <Button size="xl" onClick={onSignIn}>
            Sign in
          </Button>
        }
      />
    </Section>
  );
}

export function SettingsView({
  page,
  machineBilling,
  machines,
  subscriptions,
  apiUrl,
  clientVersion,
  buildVersion,
  theme,
  onSetTheme,
  cornerStyle,
  onSetCornerStyle,
  auth,
  onSignIn,
  onCloudSignIn,
  onOpenLocalFolder,
  onSetActiveOrganization,
}: SettingsViewProps) {
  const organization = auth ? activeOrganization(auth) : undefined;
  const teams = useContext(TeamContext);
  let content: ReactNode;

  switch (page) {
    case "machines":
      content = auth ? (
        <MachinesView
          key={organization?.id}
          auth={auth}
          onOpenLocalFolder={onOpenLocalFolder}
          {...machines}
        />
      ) : (
        <Section title="Machines">
          <MachineChoices
            guest
            onOpenFolder={machines?.localSelected ? onOpenLocalFolder : undefined}
            onContinue={onCloudSignIn ?? (() => onSignIn?.())}
          />
        </Section>
      );
      break;
    case "providers":
      content = <ProvidersSettings />;
      break;
    case "mcp-servers":
      content = <McpSettings />;
      break;
    case "plugins":
      content = <PluginsSettings />;
      break;
    case "subscriptions":
      content = <SubscriptionsSettings {...(auth ? { auth } : {})} {...subscriptions} />;
      break;
    case "account":
      content = auth ? (
        <AccountSettings auth={auth} onSetActiveOrganization={onSetActiveOrganization} />
      ) : (
        <SignInRequired
          page="Concors account"
          icon={<UserRound />}
          title="Sign in to your account"
          description="Buy a machine, connect a server or link GitHub."
          onSignIn={onSignIn}
        />
      );
      break;
    case "appearance":
      content = (
        <AppearanceSettings
          theme={theme}
          onSetTheme={onSetTheme}
          cornerStyle={cornerStyle}
          onSetCornerStyle={onSetCornerStyle}
        />
      );
      break;
    case "shortcuts":
      content = <ShortcutSettings />;
      break;
    case "notifications":
      content = <NotificationSettings />;
      break;
    case "billing":
      content = (
        <Section title="Billing & usage">
          {teams?.user && <UsageSettings />}
          {machineBilling && organization && (
            <BillingSection key={organization.id} organization={organization} />
          )}
          {!teams?.user && !machineBilling && (
            <EmptyState title="No billing or usage for this account" icon={<UserRound />} />
          )}
        </Section>
      );
      break;
    case "usage":
    case "team":
      content = teams?.user ? page === "usage" ? <UsageSettings /> : <TeamSettings /> : null;
      break;
    case "schedules":
    case "webhooks":
      // The app draws these two full width beside the settings list; this is never reached there.
      content = null;
      break;
    case "ssh-keys":
      content = (
        <SshKeysSection key={`keys-${organization?.id ?? ""}`} organization={organization} />
      );
      break;
    case "about":
      content = (
        <AboutSettings
          {...(apiUrl ? { apiUrl } : {})}
          {...(clientVersion ? { clientVersion } : {})}
          {...(buildVersion !== undefined ? { buildVersion } : {})}
        />
      );
      break;
    default: {
      const unhandledPage: never = page;
      throw new Error(`Unhandled settings page: ${unhandledPage}`);
    }
  }

  // A Settings page: the narrow width, centred inside the page gutters.
  return (
    <div className="mx-auto w-full max-w-ds-narrow-page px-ds-gutter py-ds-gutter">{content}</div>
  );
}

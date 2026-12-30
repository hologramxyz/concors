import { EmptyState, type EmptyStateProps } from "@/components/ui/empty-state";
import { MachineIcon } from "./machine-icon";
import { MachineIconPicker } from "./machine-icon-picker";
import type { DaemonUpdate, Machine } from "@concors/api-client";
import { cn } from "cn";
import {
  Activity,
  CalendarX,
  Check,
  CircleAlert,
  ChevronDown,
  ChevronRight,
  CircleArrowUp,
  Cloud,
  Copy,
  KeyRound,
  LoaderCircle,
  MapPin,
  Plus,
  RefreshCw,
  Server,
  RotateCcw,
  Settings2,
  Terminal,
  Trash2,
  Waypoints,
  Undo2,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { activeOrganization, type SignedInAuth } from "@/auth/auth-state";
import { useBillingStatus } from "@/billing/use-billing";
import { PaymentFailedWarning } from "@/billing/payment-failed-warning";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { copyText } from "@/lib/clipboard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { DaemonDetails, type DaemonConnectionInfo } from "./daemon-details.tsx";
import { MachineUsage } from "./machine-usage.tsx";
import { RenameMachineDialog } from "./rename-machine-dialog.tsx";
import { CreateMachineDialog, type MachineDraft } from "./create-machine-dialog.tsx";
import { ConnectServerDialog } from "./connect-server-dialog.tsx";
import {
  describeEnding,
  describeStatus,
  formatMonthly,
  isExternal,
  isRelayed,
  isSettingUp,
  setupProblem,
  sizeName,
  statusTone,
  isUndeployed,
  sshCommand,
  type StatusTone,
} from "./format.ts";
import { describeMachinesError, useMachines } from "./use-machines.ts";
import { useDeviceSsh, type DeviceSsh } from "./device-ssh.ts";
import { settingsInset } from "@/views/settings-classes";
import { PageSection, SettingsCard, SettingsSectionHeader } from "@/views/settings-primitives";
import { Notice } from "@/components/ui/notice";
import { Collapse } from "@/components/ui/collapse";
import { Details } from "@/components/ui/details";

import { MachineChoices, type CloudSetup } from "./guest-machines";

export interface MachinesViewProps {
  readonly initialSetup?: CloudSetup | null;
  readonly onSetupOpened?: () => void;
  readonly auth: SignedInAuth;
  readonly onOpenResources?: () => void;
  readonly onSelectLocal?: () => void;
  readonly onOpenLocalFolder?: (() => void) | undefined;
  readonly localSelected?: boolean;
  readonly focusedMachineId?: string | null;
  /** The machine the app is connected to (`local` for this computer) and that connection. */
  readonly selectedMachineId?: string;
  readonly connection?: DaemonConnectionInfo;
  /** Why the selected machine refused this device, such as "Access revoked". */
  readonly refused?: string | null;
  /**
   * Whether this client offers buying, cancelling and paying for machines. The phone leaves all of
   * that to the desktop app, as the App Store requires: no prices, plans or payment warnings.
   */
  readonly purchases?: boolean;
  /** Opens the machine from Settings, using the client's normal switcher. */
  readonly onOpen?: (machine: Machine) => Promise<void>;
  /** Whether `onOpen` can reach this machine now. */
  readonly canOpen?: (machine: Machine) => boolean;
}

/** Cloud machines of the active organization: list, create, rename, cancel, and how to connect. */
export function MachinesView({
  initialSetup,
  onSetupOpened,
  auth,
  onSelectLocal,
  onOpenLocalFolder,
  onOpenResources,
  localSelected = false,
  focusedMachineId,
  selectedMachineId,
  connection,
  refused = null,
  purchases = true,
  onOpen,
  canOpen = () => true,
}: MachinesViewProps) {
  const organization = activeOrganization(auth);
  const state = useMachines(organization?.id, { catalog: purchases });
  const ssh = useDeviceSsh(organization?.id);
  const billing = useBillingStatus(organization?.id ?? "", purchases);
  const [creating, setCreating] = useState(purchases && initialSetup === "rent");
  const [draft, setDraft] = useState<MachineDraft | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Machine | null>(null);
  const [resuming, setResuming] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // A retry that fails at once would look like a tap that did nothing, so it shows for a moment.
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying) return;
    const timer = setTimeout(() => setRetrying(false), 1_500);
    return () => clearTimeout(timer);
  }, [retrying]);
  // Asking again clears the error until the answer arrives. The notice stays through that, saying
  // it is retrying, so the old list below it is not taken for the new one.
  const [unloaded, setUnloaded] = useState<string | null>(null);
  const listError = state.error ?? (state.loading || retrying ? unloaded : null);
  if (listError !== unloaded) setUnloaded(listError);
  /** The own-server dialog: the machine it connects once added, and its command when known. */
  const [opening, setOpening] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<{
    machineId: string | null;
    command: string | null;
  } | null>(purchases && initialSetup === "connect" ? { machineId: null, command: null } : null);
  // Consume the guest’s choice once. The dialogs below wait for their organization and catalog.
  useEffect(() => {
    if (initialSetup) onSetupOpened?.();
  }, [initialSetup, onSetupOpened]);

  useEffect(() => {
    if (focusedMachineId)
      document
        .getElementById(`cloud-machine-${focusedMachineId}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [focusedMachineId, state.machines]);

  const machines = state.machines ?? [];
  const empty = state.machines !== null && machines.length === 0;
  const showChoices = purchases && empty && !!onSelectLocal;
  const localDetails = (
    <LocalDetails
      connection={localSelected ? connection : undefined}
      onOpenResources={localSelected ? onOpenResources : undefined}
    />
  );
  // Every machine is its own subscription on the same card, so a failed payment puts all of the
  // ones still running at risk. `null` while the list is loading keeps the warning plural.
  const remove = (machine: Machine) => {
    setRemoving(machine.id);
    setActionError(null);
    return state
      .cancel(machine.id)
      .then(
        () => true,
        (cause: unknown) => {
          setActionError(describeMachinesError(cause));
          return false;
        },
      )
      .finally(() => setRemoving(null));
  };
  const atRisk =
    state.machines === null
      ? null
      : machines.filter((machine) => machine.status !== "deleted" && !isExternal(machine)).length;
  const newVps = () => {
    setDraft(null);
    setCreating(true);
  };
  const connectServer = () => setConnecting({ machineId: null, command: null });
  const showConnectCommand = (machine: Machine) => {
    setActionError(null);
    void state.connectCommand(machine.id).then(
      ({ command }) => setConnecting({ machineId: machine.id, command }),
      (cause: unknown) => setActionError(describeMachinesError(cause)),
    );
  };

  const list = (
    <SettingsCard>
      <ul aria-label="Cloud machines" className="divide-y">
        {machines.map((machine) => (
          <li
            key={machine.id}
            id={`cloud-machine-${machine.id}`}
            className={cn(
              machine.id === focusedMachineId && "rounded-ds-lg ring-1 ring-focus ring-inset",
            )}
          >
            <MachineCard
              machine={machine}
              ssh={ssh}
              connection={selectedMachineId === machine.id ? connection : undefined}
              refused={selectedMachineId === machine.id ? refused : null}
              paymentFailed={purchases && billing.data?.paymentFailedAt != null}
              purchases={purchases}
              {...(onOpen && canOpen(machine)
                ? {
                    opening: opening === machine.id,
                    onOpen: () => {
                      setOpening(machine.id);
                      setActionError(null);
                      void onOpen(machine)
                        .catch((cause: unknown) => setActionError(describeMachinesError(cause)))
                        .finally(() => setOpening(null));
                    },
                  }
                : {})}
              onRename={(name) => state.rename(machine.id, name)}
              onIconChange={(icon) => state.setIcon(machine.id, icon)}
              location={
                isExternal(machine)
                  ? "Your own server"
                  : (state.catalog?.regions.find((region) => region.id === machine.region)
                      ?.location ?? readableRegion(machine.region))
              }
              onCancel={() => setCancelling(machine)}
              onShowConnectCommand={() => showConnectCommand(machine)}
              onUpdateDaemon={() =>
                state.updateDaemon(machine.id).catch((cause: unknown) => {
                  throw new Error(describeMachinesError(cause));
                })
              }
              removing={removing === machine.id}
              onRemove={() => void remove(machine)}
              onRetry={() => {
                void remove(machine).then((removed) => {
                  if (!removed) return;
                  setDraft({ name: machine.name, region: machine.region, size: machine.size });
                  setCreating(true);
                });
              }}
              resuming={resuming === machine.id}
              onResume={() => {
                setResuming(machine.id);
                setActionError(null);
                void state
                  .resume(machine.id)
                  .catch((cause: unknown) => setActionError(describeMachinesError(cause)))
                  .finally(() => setResuming(null));
              }}
            />
          </li>
        ))}
      </ul>
    </SettingsCard>
  );

  return (
    <section
      data-machines-view
      aria-label="Machines"
      className="flex w-full min-w-0 flex-col [overflow-wrap:anywhere]"
    >
      <SettingsSectionHeader
        title="Machines"
        inlineActions={!purchases}
        actions={
          (purchases || !empty || !!onSelectLocal) && (
            <MachinesRefreshButton busy={state.loading} onRefresh={state.reload} />
          )
        }
      />
      {(listError ?? actionError) && (
        <Notice
          tone="danger"
          className="mb-ds-3 items-center"
          action={
            // A failed action is over and can be dismissed. A list that did not load is still not
            // loaded, so the way past it is to ask again.
            actionError ? (
              <Button type="button" variant="ghost" onClick={() => setActionError(null)}>
                Dismiss
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                disabled={retrying || state.loading}
                onClick={() => {
                  setRetrying(true);
                  state.reload();
                }}
              >
                {retrying || state.loading ? "Retrying…" : "Retry"}
              </Button>
            )
          }
        >
          {actionError ?? listError}
        </Notice>
      )}

      {purchases && (
        <PaymentFailedWarning
          className="mb-ds-section"
          organizationId={organization?.id}
          paymentFailedAt={billing.data?.paymentFailedAt ?? null}
          atRisk={atRisk}
          onReturn={() => void billing.refresh()}
        />
      )}

      <div>
        {showChoices ? (
          <>
            <MachineChoices
              onOpenFolder={localSelected ? onOpenLocalFolder : undefined}
              onSelectLocal={onSelectLocal}
              canRent={!!state.catalog && !!organization}
              canConnect={!!organization && (!!state.catalog || !state.loading)}
              onContinue={(choice) => (choice === "rent" ? newVps() : connectServer())}
            />
            <SettingsCard className="mt-ds-3">{localDetails}</SettingsCard>
          </>
        ) : (
          onSelectLocal && (
            <PageSection title="This computer">
              <div aria-label="Local machine">
                <SettingsCard>
                  <div
                    className={cn(
                      settingsInset,
                      "flex flex-col items-start justify-between gap-ds-3 md:flex-row md:items-center",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <MachineIcon local className="size-6 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2.5 text-ui">
                          Your local files, terminals, and agents.
                          {localSelected && <Badge variant="secondary">Current</Badge>}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="md"
                      className="shrink-0"
                      onClick={onSelectLocal}
                    >
                      {localSelected ? "Open project" : "Use this computer"}
                    </Button>
                  </div>
                  {localDetails}
                </SettingsCard>
              </div>
            </PageSection>
          )
        )}

        {showChoices ? null : purchases ? (
          <PageSection
            title="Cloud machines"
            action={
              <NewMachineMenu
                variant="outline"
                size="md"
                disabled={state.catalog === null || !organization}
                onNewVps={newVps}
                onConnectServer={connectServer}
              />
            }
          >
            {state.machines === null ? (
              !listError && (
                <p role="status" className="text-sm text-muted-foreground">
                  Loading machines…
                </p>
              )
            ) : empty ? (
              <SettingsCard>
                <EmptyState compact inset="card" title="No cloud machines yet" />
              </SettingsCard>
            ) : (
              list
            )}
          </PageSection>
        ) : empty ? (
          <MachinesEmptyState
            action={
              <Button size="xl" disabled={state.loading} onClick={state.reload}>
                Refresh
              </Button>
            }
          />
        ) : (
          state.machines !== null && list
        )}
      </div>

      {creating && state.catalog && organization && (
        <CreateMachineDialog
          organizationId={organization.id}
          organizationName={organization.name}
          catalog={state.catalog}
          initial={draft}
          onCreate={async (input) => {
            await state.create(input).catch((cause: unknown) => {
              throw new Error(describeMachinesError(cause));
            });
          }}
          onClose={() => setCreating(false)}
        />
      )}

      {connecting && organization && (
        <ConnectServerDialog
          organizationName={organization.name}
          machine={machines.find((machine) => machine.id === connecting.machineId) ?? null}
          command={connecting.command}
          onRefresh={state.refreshMachines}
          onAdd={async (name) => {
            const added = await state.addServer(name).catch((cause: unknown) => {
              throw new Error(describeMachinesError(cause));
            });
            setConnecting({ machineId: added.machine.id, command: added.command });
          }}
          onClose={() => setConnecting(null)}
        />
      )}

      {cancelling && (
        <CancelMachineDialog
          machine={cancelling}
          onConfirm={async () => {
            await state.cancel(cancelling.id).catch((cause: unknown) => {
              throw new Error(describeMachinesError(cause));
            });
          }}
          onClose={() => setCancelling(null)}
        />
      )}
    </section>
  );
}

const TONE_CLASS: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground/50",
  pending: "bg-status-warning-mark",
  success: "bg-status-success-mark",
  danger: "bg-destructive",
};

/** Same palette as invoice statuses in Settings → Billing. */
const BADGE_TONE_CLASS: Record<StatusTone | "info", string> = {
  neutral: "border-border bg-muted/50 text-muted-foreground",
  pending: "border-transparent bg-status-warning-bg text-status-warning",
  success: "border-transparent bg-status-success-bg text-status-success",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
  info: "border-transparent bg-status-info-bg text-status-info",
};

export function MachinesRefreshButton({
  busy,
  onRefresh,
}: {
  readonly busy: boolean;
  readonly onRefresh: () => void;
}) {
  return (
    <SidebarTooltip place="title-bar" content="Refresh">
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onRefresh}
        disabled={busy}
        aria-label="Refresh"
      >
        <RefreshCw className={cn(busy && "animate-spin")} aria-hidden="true" />
      </Button>
    </SidebarTooltip>
  );
}

export function MachinesEmptyState({
  title = "No machines yet",
  ...props
}: Omit<EmptyStateProps, "icon" | "title"> & { readonly title?: string }) {
  return <EmptyState icon={<Cloud />} title={title} {...props} />;
}

function MachineCard({
  machine,
  ssh,
  connection,
  refused,
  paymentFailed,
  location,
  onRename,
  onIconChange,
  onCancel,
  onShowConnectCommand,
  onUpdateDaemon,
  onResume,
  resuming,
  onRemove,
  onRetry,
  removing,
  purchases,
  onOpen,
  opening = false,
}: {
  readonly machine: Machine;
  readonly ssh: DeviceSsh;
  /** Set only while this is the machine the app is connected to. */
  readonly connection: DaemonConnectionInfo | undefined;
  /** Why this machine refused the device. It may be running, but not for this device. */
  readonly refused: string | null;
  /** The organization's card is failing, so this machine is on Stripe's retry clock. */
  readonly paymentFailed: boolean;
  readonly location: string;
  readonly onRename: (name: string) => Promise<void>;
  readonly onIconChange: (icon: string | null) => Promise<void>;
  readonly onCancel: () => void;
  /** For the person's own server still waiting to connect: shows a new setup command. */
  readonly onShowConnectCommand: () => void;
  /** Installs the pending daemon update now; the owner has confirmed. Rejects with a message. */
  readonly onUpdateDaemon: () => Promise<void>;
  readonly onResume: () => void;
  readonly resuming: boolean;
  /** Only offered for machines that were never deployed. */
  readonly onRemove: () => void;
  readonly onRetry: () => void;
  readonly removing: boolean;
  /** See MachinesView: without purchases, no price and no cancel, remove or keep actions. */
  readonly purchases: boolean;
  /** Present when this client opens machines from here and this one can be opened now. */
  readonly onOpen?: () => void;
  readonly opening?: boolean;
}) {
  const tone = refused ? "danger" : statusTone(machine);
  // No server and no bill: nothing ends, renews or can be connected to.
  const undeployed = isUndeployed(machine);
  const ending = undeployed ? null : describeEnding(machine);
  // The person's own server: no region, size, price or renewal, and removing it is immediate.
  const external = isExternal(machine);
  return (
    <div>
      <div className={cn("@container", settingsInset)}>
        <div className="flex flex-wrap items-center justify-between gap-ds-3">
          <div className="min-w-0 basis-full @md:flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <MachineIconPicker machine={machine} onSave={onIconChange} />
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  TONE_CLASS[tone],
                  tone === "pending" && "animate-pulse",
                )}
                aria-hidden="true"
              />
              <h4 className="min-w-0 text-ui font-medium break-all">{machine.name}</h4>
              {!undeployed && <RenameMachineDialog machine={machine} onRename={onRename} />}
              <Badge variant="outline" className={BADGE_TONE_CLASS[tone]}>
                {refused ?? (undeployed ? "Not deployed" : describeStatus(machine))}
              </Badge>
              {connection && !refused && <Badge variant="secondary">Current</Badge>}
              {ending && <Badge variant="secondary">{ending}</Badge>}
              {paymentFailed &&
                !ending &&
                !undeployed &&
                !external &&
                machine.status !== "deleted" && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge variant="destructive">At risk</Badge>
                    </TooltipTrigger>
                    <TooltipContent>
                      This machine is deleted, with everything on it, if the payment keeps failing.
                    </TooltipContent>
                  </Tooltip>
                )}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              {external ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <Server className="size-ds-icon-xs shrink-0" aria-hidden="true" />
                    {location}
                  </span>
                  {isRelayed(machine) && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={0}
                          className="inline-flex cursor-help items-center gap-1.5 underline decoration-dotted underline-offset-4"
                        >
                          <Waypoints className="size-ds-icon-xs shrink-0" aria-hidden="true" />
                          Through the Concors relay
                        </span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-64">
                        The internet can&apos;t reach this server directly, for example behind a
                        home router or a firewall, so Concors connects to it through its relay. Your
                        traffic stays encrypted end to end.
                      </TooltipContent>
                    </Tooltip>
                  )}
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5" title={machine.region}>
                    <MapPin className="size-ds-icon-xs shrink-0" aria-hidden="true" />
                    {location}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Server className="size-ds-icon-xs shrink-0" aria-hidden="true" />
                    {sizeName(machine.size)}
                  </span>
                  {!undeployed && purchases && <span>{formatMonthly(machine.monthlyPrice)}</span>}
                </>
              )}
            </div>
          </div>
          {purchases && onOpen && !undeployed && !isSettingUp(machine) && (
            <Button
              variant="outline"
              size="md"
              className="shrink-0"
              onClick={onOpen}
              disabled={opening}
            >
              Open project
            </Button>
          )}
          {!purchases ? (
            onOpen && (
              <Button
                variant="outline"
                size="md"
                className="shrink-0"
                onClick={onOpen}
                disabled={opening}
              >
                {connection ? "Open" : "Connect"}
              </Button>
            )
          ) : undeployed ? (
            <div className="flex shrink-0 flex-wrap justify-end gap-2">
              <Button variant="ghost" size="md" onClick={onRemove} disabled={removing}>
                <Trash2 data-icon="inline-start" aria-hidden="true" />
                Remove
              </Button>
              <Button variant="outline" size="md" onClick={onRetry} disabled={removing}>
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                Try again
              </Button>
            </div>
          ) : ending ? (
            <Button variant="outline" size="md" onClick={onResume} disabled={resuming}>
              <Undo2 data-icon="inline-start" aria-hidden="true" />
              {resuming ? "Resuming…" : "Keep machine"}
            </Button>
          ) : (
            <SidebarTooltip place="title-bar" content={`${external ? "Remove" : "Cancel"} machine`}>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onCancel}
                aria-label={`${external ? "Remove" : "Cancel"} ${machine.name}`}
              >
                {external ? <Trash2 aria-hidden="true" /> : <CalendarX aria-hidden="true" />}
              </Button>
            </SidebarTooltip>
          )}
        </div>
      </div>

      {machine.lastError && !undeployed && !(external && machine.status === "provisioning") && (
        <p role="alert" className="selectable mx-ds-4 mb-ds-3 text-xs text-destructive">
          {machine.lastError}
        </p>
      )}

      {machine.daemonUpdate && machine.status === "running" && !undeployed && (
        <DaemonUpdateNotice
          machine={machine}
          update={machine.daemonUpdate}
          onUpdate={onUpdateDaemon}
        />
      )}

      {undeployed ? (
        <div className={cn(settingsInset, "border-t")}>
          <Notice role="status" tone="danger">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">This machine couldn't be deployed</p>
              <p className="text-sm text-muted-foreground">
                {purchases ? (
                  <>
                    The order didn't go through, so no server was created
                    {machine.monthlyPrice ? " and its payment was refunded" : ""}. Try again to pick
                    another region or size, or remove it.
                  </>
                ) : (
                  "No server was created. Try again or remove it in the Concors desktop app."
                )}
              </p>
            </div>
          </Notice>
        </div>
      ) : external && machine.status === "provisioning" ? (
        <div className={cn(settingsInset, "border-t")}>
          <SetupPanel
            problem={machine.lastError}
            title={machine.lastError ? "The last attempt didn't work" : "Waiting for your server"}
            detail={
              machine.lastError
                ? "Fix this, then run the same setup command again."
                : "Run the setup command on your server to connect it."
            }
          >
            {purchases ? (
              <Button variant="outline" size="md" onClick={onShowConnectCommand}>
                <Terminal data-icon="inline-start" aria-hidden="true" />
                Show setup command
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Its setup command is in the Concors desktop app.
              </p>
            )}
          </SetupPanel>
        </div>
      ) : isSettingUp(machine) ? (
        <div className={cn(settingsInset, "border-t")}>
          <SetupPanel
            problem={setupProblem(machine)}
            title={
              setupProblem(machine) ? "Installing Concors hit a problem" : "Installing Concors"
            }
            detail={
              setupProblem(machine)
                ? "Concors tries again by itself in a few minutes."
                : isExternal(machine)
                  ? "Your server is connected. This takes a few minutes; nothing to do on your side."
                  : "Your server is ready. Concors is installing itself on it, which takes about a minute."
            }
          />
        </div>
      ) : machine.status === "provisioning" ? (
        <div className={cn(settingsInset, "border-t")}>
          <Notice
            role="status"
            icon={
              <LoaderCircle
                className="animate-spin text-fg-secondary motion-reduce:animate-none"
                aria-hidden="true"
              />
            }
          >
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">
                {machine.ovhState === "order:documentsRequested"
                  ? "Waiting for provider review"
                  : "Setting up your machine"}
              </p>
              <p className="text-sm text-muted-foreground">
                {machine.ovhState === "order:documentsRequested"
                  ? "The provider needs to review this order before setup can continue."
                  : "Your server is being prepared. Connection details and usage will appear here as they become available."}
              </p>
            </div>
          </Notice>
          {(machine.ipv4 || machine.paidUntil) && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-muted-foreground">
              {machine.ipv4 && (
                <p>
                  Address <span className="selectable ml-2 font-mono">{machine.ipv4}</span>
                </p>
              )}
              {machine.paidUntil && (
                <p className="ml-auto">
                  Renews on{" "}
                  {new Date(machine.paidUntil).toLocaleDateString(undefined, {
                    dateStyle: "medium",
                  })}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-6 border-t px-ds-4 py-ds-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-10">
          <dl className="grid content-start gap-5 text-xs sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <dt className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                Address
              </dt>
              {isRelayed(machine) ? (
                <dd>Through the Concors relay</dd>
              ) : (
                <dd className="selectable font-mono break-all">{machine.ipv4 ?? "Assigning…"}</dd>
              )}
            </div>
            {machine.paidUntil && (
              <div>
                <dt className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  {ending ? "Available until" : "Renews on"}
                </dt>
                <dd>
                  {new Date(machine.paidUntil).toLocaleDateString(undefined, {
                    dateStyle: "medium",
                  })}
                </dd>
              </div>
            )}
          </dl>
          <MachineUsage machine={machine} />
        </div>
      )}
      {!undeployed && (
        <AdvancedDetails>
          <div className="space-y-4">
            <DaemonDetails
              connection={connection}
              reportedVersion={machine.agentVersion}
              seenAt={machine.agentSeenAt}
              error={machine.agentError}
            />
            <div>
              <p className="mb-3 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                SSH access
              </p>
              <SshAccess machine={machine} ssh={ssh} />
            </div>
          </div>
        </AdvancedDetails>
      )}
    </div>
  );
}

/**
 * A newer daemon is waiting for this machine. The control plane installs it once no agent is
 * working or waiting, so the owner only needs to act to get it sooner, at the cost of whatever the
 * agents are doing right now.
 */
function DaemonUpdateNotice({
  machine,
  update,
  onUpdate,
}: {
  readonly machine: Machine;
  readonly update: DaemonUpdate;
  readonly onUpdate: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (update.installing)
    return (
      <Notice
        role="status"
        className="mx-ds-4 mb-ds-3"
        icon={
          <LoaderCircle
            className="animate-spin text-fg-secondary motion-reduce:animate-none"
            aria-hidden="true"
          />
        }
      >
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">Updating to version {update.version}</p>
          <p className="text-sm text-muted-foreground">
            This machine's agents restart when the update is installed. Your conversations are kept.
          </p>
        </div>
      </Notice>
    );
  const dialog = (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) setError(null);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="md" className="shrink-0">
          Update now
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Update {machine.name} now?</DialogTitle>
          <DialogDescription>
            Updating restarts this machine's agents. Anything they're doing right now will stop;
            your conversations are kept.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Not now
          </Button>
          <Button
            disabled={pending}
            onClick={() => {
              setPending(true);
              setError(null);
              onUpdate()
                .then(() => setOpen(false))
                .catch((cause: unknown) => {
                  setError(cause instanceof Error ? cause.message : "Could not start the update");
                })
                .finally(() => setPending(false));
            }}
          >
            {pending ? "Starting update…" : "Update now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return (
    <Notice
      role="group"
      aria-label="Update available"
      tone="info"
      className="mx-ds-4 mb-ds-3"
      icon={<CircleArrowUp className="text-status-info-mark" aria-hidden="true" />}
      action={dialog}
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium">Update available: version {update.version}</p>
        <p className="text-sm text-muted-foreground">
          It installs by itself when no agent on this machine is working or waiting for you.
        </p>
      </div>
    </Notice>
  );
}

function LocalDetails({
  connection,
  onOpenResources,
}: {
  connection: DaemonConnectionInfo | undefined;
  onOpenResources: (() => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const row =
    "flex w-full cursor-pointer items-center gap-ds-3 px-ds-group py-ds-3 text-ui text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-hover hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus focus-visible:outline-none";
  return (
    <>
      {onOpenResources && (
        <button type="button" className={row} onClick={onOpenResources}>
          <Activity className="size-ds-icon-md" aria-hidden />
          Resources
          <ChevronRight className="ml-auto size-ds-icon-md" aria-hidden />
        </button>
      )}
      <button
        type="button"
        className={row}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Settings2 className="size-ds-icon-md" aria-hidden />
        Advanced
        <ChevronDown
          aria-hidden
          className={cn(
            "ml-auto size-ds-icon-md transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
        />
      </button>
      <Collapse open={expanded}>
        <div className="px-ds-group pb-ds-group">
          <DaemonDetails connection={connection} />
        </div>
      </Collapse>
    </>
  );
}

/** The collapsed footer of a machine card: the daemon behind it and how to reach it. */
function AdvancedDetails({ children }: { readonly children: ReactNode }) {
  return (
    <Details className="group border-t">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-ds-3 px-ds-4 py-ds-3 text-xs text-muted-foreground transition-colors select-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <Settings2 className="size-ds-icon-xs" aria-hidden="true" />
          Advanced
        </span>
        <ChevronDown
          className="size-ds-icon-sm shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>
      <div className="border-t bg-muted/50 px-ds-4 py-ds-3">{children}</div>
    </Details>
  );
}

/** Where an own server is in its setup: live, or what went wrong and what happens next. */
function SetupPanel({
  title,
  detail,
  problem,
  children,
}: {
  readonly title: string;
  readonly detail: string;
  /** What went wrong, in Concors' words; `null` while all is well. */
  readonly problem: string | null;
  readonly children?: ReactNode;
}) {
  return (
    <Notice
      role="status"
      tone={problem ? "warning" : "neutral"}
      icon={
        problem ? (
          <CircleAlert className="text-status-warning-mark" aria-hidden="true" />
        ) : (
          <LoaderCircle
            className="animate-spin text-fg-secondary motion-reduce:animate-none"
            aria-hidden="true"
          />
        )
      }
    >
      <div className="min-w-0 space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium">{title}</p>
          {problem && (
            <p className="selectable text-sm break-words text-status-warning">{problem}</p>
          )}
          <p className="text-sm text-muted-foreground">{detail}</p>
        </div>
        {children}
      </div>
    </Notice>
  );
}

/** Buy a VPS from Concors, or connect a server the person already has. */
function NewMachineMenu({
  variant,
  size,
  disabled,
  onNewVps,
  onConnectServer,
}: {
  readonly variant?: "outline";
  readonly size?: "md" | "xl";
  readonly disabled: boolean;
  readonly onNewVps: () => void;
  readonly onConnectServer: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} size={size} disabled={disabled}>
          <Plus data-icon="inline-start" aria-hidden="true" />
          New machine
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="w-72 rounded-[calc(var(--radius-md)+(0.375rem)*var(--concentric))] p-1.5"
      >
        <DropdownMenuItem onSelect={onNewVps} className="items-start gap-3 py-2">
          <Cloud className="mt-0.5" aria-hidden="true" />
          <span className="space-y-0.5">
            <span className="block font-medium">New VPS</span>
            <span className="block text-xs text-muted-foreground">
              From Concors, billed monthly
            </span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onConnectServer} className="items-start gap-3 py-2">
          <Server className="mt-0.5" aria-hidden="true" />
          <span className="space-y-0.5">
            <span className="block font-medium">Connect your own server</span>
            <span className="block text-xs text-muted-foreground">Run one command on it, free</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function readableRegion(region: string): string {
  return region
    .split("-")
    .map((part) => (part.length <= 2 ? part : `${part[0]}${part.slice(1).toLowerCase()}`))
    .join(" ");
}

/**
 * How to reach this machine from a terminal. Using a machine in Concors never needs SSH; this is
 * for people who want plain `ssh`. The desktop app sets up a key for this computer on request,
 * elsewhere a command appears once the person has added a key of their own in Settings.
 */
function SshAccess({ machine, ssh }: { readonly machine: Machine; readonly ssh: DeviceSsh }) {
  if (isRelayed(machine))
    return (
      <span className="text-muted-foreground">
        This server is reached through the Concors relay, so plain SSH from this computer doesn't
        reach it. Use your own way in, or the terminal in Concors.
      </span>
    );
  const plain = sshCommand(machine);
  if (plain === null) return <span className="text-muted-foreground">—</span>;

  if (ssh.supported) {
    if (ssh.registered && ssh.key) {
      const command = sshCommand(machine, ssh.key.path) ?? plain;
      return (
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <code className="selectable font-mono break-all">{command}</code>
            <CopyButton text={command} />
          </div>
          {ssh.justRegistered && (
            <p role="status" className="text-xs text-muted-foreground">
              Your key reaches this machine within a few seconds.
            </p>
          )}
        </div>
      );
    }
    return (
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <Button variant="outline" size="md" disabled={ssh.settingUp} onClick={ssh.setUp}>
          <KeyRound data-icon="inline-start" aria-hidden="true" />
          {ssh.settingUp ? "Setting up…" : "Set up SSH on this computer"}
        </Button>
        {ssh.error ? (
          <p role="alert" className="text-xs break-words text-destructive">
            {ssh.error}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Only needed to connect from your own terminal.
          </p>
        )}
      </div>
    );
  }

  if (ssh.hasKeys)
    return (
      <div className="flex min-w-0 items-center gap-2">
        <code className="selectable font-mono break-all">{plain}</code>
        <CopyButton text={plain} />
      </div>
    );
  return (
    <span className="text-muted-foreground">
      Add an SSH key in Settings to connect from your own terminal.
    </span>
  );
}

function CopyButton({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  return (
    <SidebarTooltip
      place="above"
      content={
        error
          ? "Could not copy. Select the SSH command and copy it manually."
          : copied
            ? "Copied"
            : "Copy SSH command"
      }
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={error ? "Copy failed; try again" : "Copy SSH command"}
        onClick={() => {
          void copyText(text).then(
            () => {
              setCopied(true);
              setError(false);
              setTimeout(() => setCopied(false), 1500);
            },
            () => {
              setCopied(false);
              setError(true);
            },
          );
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </SidebarTooltip>
  );
}

function CancelMachineDialog({
  machine,
  onConfirm,
  onClose,
}: {
  readonly machine: Machine;
  readonly onConfirm: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const until = machine.paidUntil
    ? new Date(machine.paidUntil).toLocaleDateString(undefined, { dateStyle: "medium" })
    : "the end of the paid month";
  const external = isExternal(machine);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {external ? "Remove" : "Cancel"} {machine.name}?
          </DialogTitle>
          <DialogDescription>
            {external
              ? "Concors stops its services on the server and removes its access. The server itself, your files and your own SSH keys stay as they are."
              : `The machine keeps running until ${until}, then it is deleted and nothing is charged again. You can change your mind until then. The current month is not refunded.`}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Keep it
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => {
              setPending(true);
              setError(null);
              onConfirm()
                .then(onClose)
                .catch((cause: unknown) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : `Could not ${external ? "remove" : "cancel"} the machine`,
                  );
                })
                .finally(() => setPending(false));
            }}
          >
            {external
              ? pending
                ? "Removing…"
                : "Remove machine"
              : pending
                ? "Cancelling…"
                : "Cancel machine"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

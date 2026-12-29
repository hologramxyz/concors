import { useState, type ReactNode } from "react";
import { Cloud, Laptop, Server } from "lucide-react";
import type { Machine } from "@concors/api-client";
import { useBillingStatus } from "@/billing/use-billing";
import { ConnectServerDialog } from "@/machines/connect-server-dialog";
import { CreateMachineDialog } from "@/machines/create-machine-dialog";
import { formatMonthly, isSoldOut, sizeName } from "@/machines/format";
import { describeMachinesError, useMachines } from "@/machines/use-machines";
import { machineAvailability, type Host } from "@/workspace/machines";
import { cn } from "cn";
import { optionCard } from "@/components/ui/option-card";
import { StepFrame } from "./frame";
import { currentMachine, initialWhere, ownedMachines } from "./model";
import type { SetupRecord, SetupWhere } from "./store";

type Open = Extract<SetupRecord, { status: "open" }>;

export interface WhereStepProps {
  record: Open;
  /** Signed in, with the organization a machine is bought for; null for a guest. */
  organization: { id: string; name: string } | null;
  /** The machine Concors is on now, which setup carries on with when it is not this computer. */
  selectedHost: Host;
  onSignIn: () => void;
  /** Chooses this computer and moves on. */
  onLocal: () => void;
  /** A machine was bought or connected; setup moves on and follows it. */
  onMachine: (where: Exclude<SetupWhere, "local">, machine: Machine) => void;
  /** Keeps the choice, so it is still made after signing in. */
  onChoose: (where: SetupWhere, size?: string) => void;
  onNext: () => void;
  onSkip: () => void;
}

/** First step: where the agents run. This computer, a cloud machine bought here, or one's own server. */
export function WhereStep(props: WhereStepProps) {
  const { record, organization } = props;
  const where = record.where ?? "cloud";
  const common = {
    step: 0,
    title: "Where should your agents run?",
    description:
      "Agents need a machine to work on. Start on this computer, or give them one in the cloud that keeps working while your laptop sleeps. You can add more machines any time.",
    onSkip: props.onSkip,
  };
  // Buying or connecting a machine needs an account; a guest signs in and comes back here.
  if (!organization)
    return (
      <StepFrame
        {...common}
        primary={
          where === "local"
            ? { label: "Continue", onClick: props.onLocal }
            : { label: "Sign in to continue", onClick: props.onSignIn }
        }
      >
        <Choices where={where} onChoose={(next) => props.onChoose(next)}>
          {where !== "local" && (
            <p className="mt-3 text-sm text-muted-foreground">
              {where === "cloud" ? "Buying a cloud machine" : "Connecting your own server"} needs an
              account. Sign in and setup carries on from here.
            </p>
          )}
        </Choices>
      </StepFrame>
    );
  return <SignedInWhere {...props} organization={organization} />;
}

function SignedInWhere({
  record,
  organization,
  selectedHost,
  onLocal,
  onMachine,
  onChoose,
  onNext,
  onSkip,
}: WhereStepProps & { organization: { id: string; name: string } }) {
  const machines = useMachines(organization.id);
  // A machine bought or connected in this setup, or else the one Concors is already on.
  const current = record.machineId ? null : currentMachine(selectedHost, machines.machines);
  const where = initialWhere(record.where, current, machines.machines);
  // Machines of the chosen kind the account already has: offered first, so owning one never
  // leads to payment. "new" picks buying or connecting another.
  const owned = where === "local" ? [] : ownedMachines(machines.machines, where);
  const [picked, setPicked] = useState<string | null>(null);
  const existing =
    picked === "new" ? undefined : (owned.find((machine) => machine.id === picked) ?? owned[0]);
  const billing = useBillingStatus(organization.id).data;
  const [buying, setBuying] = useState(false);
  const [connecting, setConnecting] = useState<{ machineId: string; command: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const catalog = machines.catalog;
  const region = catalog?.regions[0]?.id ?? "";
  // The smallest sizes: setup is for a first machine, and every size stays a click away.
  const sizes = (catalog?.sizes ?? []).filter((size) => !isSoldOut(size, region)).slice(0, 3);
  const size = sizes.some((candidate) => candidate.id === record.size) ? record.size : sizes[0]?.id;
  const price = (id: string) =>
    billing?.prices.find((candidate) => candidate.size === id)?.monthlyPrice ??
    catalog?.sizes.find((candidate) => candidate.id === id)?.monthlyPrice ??
    null;
  // A machine already: carry on with it rather than buy another.
  const chosen = record.machineId ? record.where === where : current?.where === where;
  const primary = chosen
    ? { label: "Continue", onClick: onNext }
    : where === "local"
      ? { label: "Continue", onClick: onLocal }
      : existing
        ? { label: `Continue with ${existing.name}`, onClick: () => onMachine(where, existing) }
        : where === "cloud"
          ? {
              label: "Continue to payment",
              disabled: !catalog || !size,
              onClick: () => setBuying(true),
            }
          : { label: "Connect a server", onClick: () => setAdding(true) };
  return (
    <StepFrame
      step={0}
      title="Where should your agents run?"
      description="Agents need a machine to work on. Start on this computer, or give them one in the cloud that keeps working while your laptop sleeps. You can add more machines any time."
      primary={primary}
      onSkip={onSkip}
    >
      <Choices
        where={where}
        onChoose={(next) => {
          setPicked(null);
          onChoose(next, size);
        }}
      >
        {where !== "local" && !chosen && owned.length > 0 && (
          <div
            role="radiogroup"
            aria-label={where === "cloud" ? "Your cloud machines" : "Your servers"}
            className="mt-ds-3 space-y-ds-2"
          >
            {owned.map((machine) => (
              <OwnedChoice
                key={machine.id}
                checked={existing?.id === machine.id}
                onClick={() => setPicked(machine.id)}
                title={machine.name}
                detail={AVAILABILITY_LABEL[machineAvailability(machine)]}
              />
            ))}
            <OwnedChoice
              checked={!existing}
              onClick={() => setPicked("new")}
              title={where === "cloud" ? "A new cloud machine" : "Another server"}
              detail={where === "cloud" ? "Choose a size and pay" : "Run one command on it"}
            />
          </div>
        )}
        {where === "cloud" && !chosen && !existing && (
          <div className="mt-3">
            {machines.error && !catalog ? (
              <p role="alert" className="text-sm text-destructive">
                {machines.error}
              </p>
            ) : !catalog ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading sizes…
              </p>
            ) : (
              <div
                role="radiogroup"
                aria-label="Machine size"
                className="grid gap-2 sm:grid-cols-3"
              >
                {sizes.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    role="radio"
                    aria-checked={candidate.id === size}
                    onClick={() => onChoose("cloud", candidate.id)}
                    className={cn(
                      "rounded-lg px-3 py-2.5 text-left text-xs outline-none focus-visible:ring-1 focus-visible:ring-focus",
                      optionCard(candidate.id === size),
                    )}
                  >
                    <span className="block text-sm font-semibold">{sizeName(candidate.id)}</span>
                    <span className="text-muted-foreground">
                      {candidate.vcpus} vCPU, {candidate.ramGb} GB
                    </span>
                    <span className="mt-1 block font-medium">
                      {formatMonthly(price(candidate.id))}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              Ready in a few minutes. Cancel any time. More sizes and locations on the next screen.
            </p>
          </div>
        )}
        {chosen && (
          <p className="mt-3 text-sm text-muted-foreground">
            {current
              ? `You're on ${current.name}. Setup carries on with it.`
              : `${where === "cloud" ? "Your cloud machine is" : "Your server is"} set. Setup follows it from here.`}
          </p>
        )}
      </Choices>
      {buying && catalog && size && (
        <CreateMachineDialog
          organizationId={organization.id}
          organizationName={organization.name}
          catalog={catalog}
          initial={{ name: "cloud", region, size }}
          onCreate={async (input) => {
            const machine = await machines.create(input).catch((cause: unknown) => {
              throw new Error(describeMachinesError(cause));
            });
            onMachine("cloud", machine);
          }}
          onClose={() => setBuying(false)}
        />
      )}
      {(adding || connecting) && (
        <ConnectServerDialog
          organizationName={organization.name}
          machine={
            machines.machines?.find((machine) => machine.id === connecting?.machineId) ?? null
          }
          command={connecting?.command ?? null}
          onRefresh={machines.refreshMachines}
          onAdd={async (name) => {
            const added = await machines.addServer(name).catch((cause: unknown) => {
              throw new Error(describeMachinesError(cause));
            });
            setConnecting({ machineId: added.machine.id, command: added.command });
          }}
          onClose={() => {
            setAdding(false);
            const added = machines.machines?.find(
              (machine) => machine.id === connecting?.machineId,
            );
            setConnecting(null);
            // Closed after adding it: setup follows the server while it finishes connecting.
            if (added) onMachine("server", added);
          }}
        />
      )}
    </StepFrame>
  );
}

const AVAILABILITY_LABEL = {
  connectable: "Online",
  provisioning: "Setting up",
  offline: "Offline",
} as const;

/** A machine the account already has, or the option to add another, under the chosen kind. */
function OwnedChoice({
  checked,
  onClick,
  title,
  detail,
}: {
  checked: boolean;
  onClick: () => void;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={cn(
        "flex min-h-(--ds-size-row) w-full items-center justify-between gap-ds-3 rounded-ds-md px-ds-3 py-ds-1 text-left text-ui outline-none focus-visible:ring-1 focus-visible:ring-focus",
        optionCard(checked),
      )}
    >
      <span className="min-w-0 truncate font-medium">{title}</span>
      <span className="shrink-0 text-xs text-fg-secondary">{detail}</span>
    </button>
  );
}

function Choices({
  where,
  onChoose,
  children,
}: {
  where: SetupWhere;
  onChoose: (where: SetupWhere) => void;
  children?: ReactNode;
}) {
  return (
    <div role="radiogroup" aria-label="Where agents run" className="space-y-2.5">
      <Choice
        value="local"
        where={where}
        onChoose={onChoose}
        icon={<Laptop className="size-ds-icon-md" />}
        title="This computer"
        badge="Free"
        description="Agents work while Concors is open and this computer is awake. Nothing to set up."
      />
      <Choice
        value="cloud"
        where={where}
        onChoose={onChoose}
        icon={<Cloud className="size-ds-icon-md" />}
        title="A Concors cloud machine"
        badge="Recommended"
        description="A server we set up and look after. Agents keep working around the clock, and you reach them from any device."
      >
        {where === "cloud" && children}
      </Choice>
      <Choice
        value="server"
        where={where}
        onChoose={onChoose}
        icon={<Server className="size-ds-icon-md" />}
        title="Your own server"
        badge="Free"
        description="Run one command on a server you already have, and Concors sets up the rest."
      >
        {where === "server" && children}
      </Choice>
    </div>
  );
}

function Choice({
  value,
  where,
  onChoose,
  icon,
  title,
  badge,
  description,
  children,
}: {
  value: SetupWhere;
  where: SetupWhere;
  onChoose: (where: SetupWhere) => void;
  icon: ReactNode;
  title: string;
  badge: string;
  description: string;
  children?: ReactNode;
}) {
  const selected = where === value;
  return (
    <div
      className={cn(
        "rounded-xl px-4 py-3.5 has-[[data-option]:focus-visible:not([data-pointer-focus])]:ring-1 has-[[data-option]:focus-visible:not([data-pointer-focus])]:ring-focus",
        optionCard(selected),
      )}
    >
      <button
        type="button"
        role="radio"
        data-option=""
        aria-checked={selected}
        onClick={() => onChoose(value)}
        className="flex w-full items-start gap-3.5 text-left outline-none"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-semibold">
            {title}
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                badge === "Recommended"
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {badge}
            </span>
          </span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
            {description}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 size-[18px] shrink-0 rounded-full border-[1.5px]",
            selected ? "border-[5px] border-foreground" : "border-muted-foreground/40",
          )}
        />
      </button>
      {children && (
        // The icon's column and gap again, so what the card adds starts where its description does.
        <div className="flex gap-3.5">
          <span aria-hidden="true" className="w-9 shrink-0" />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { Machine } from "@concors/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { describeStatus } from "@/machines/format";
import { useMachines } from "@/machines/use-machines";
import { useTeam } from "@/team/state";
import { LOCAL_HOST, machineAvailability, machineHost, type Host } from "@/workspace/machines";
import { AgentsStep } from "./agents-step";
import { FirstAgentStep } from "./first-agent-step";
import { StepRail } from "./frame";
import { PhoneStep } from "./phone-step";
import { ProjectStart } from "./project-start";
import { ProjectStep } from "./project-step";
import {
  finishSetup,
  isProjectWelcome,
  opensSetup,
  saveGuidedSetup,
  startFirstRun,
  useSetupRecord,
  type SetupRecord,
} from "./store";
import type { WelcomeAction } from "./welcome-composer";
import { WhereStep } from "./where-step";

type Open = Extract<SetupRecord, { status: "open" }>;

export interface FirstRunSetupProps {
  /** The selected machine's workspace has loaded, so whether it has workspaces is known. */
  ready: boolean;
  hasWorkspace: boolean;
  organization: { id: string; name: string } | null;
  selectedHost: Host;
  onSelectMachine: (host: Host) => void;
  onSignIn: () => void;
  onWelcomeStart: (action: WelcomeAction, message: string) => void;
  onWelcomeSignIn: (() => void) | undefined;
  onOpenFolder: () => void;
  onClone: () => void;
  onNewWorkspace: () => void;
  newWorkspaceBusy: boolean;
  openingFolder: boolean;
  newWorkspaceError: string | null;
  onSelectProject: (projectId: string) => void;
  onNewChat: (projectId: string) => Promise<void>;
  onShowChat: (projectId: string, tabId: string) => void;
}

/** Start with a project. Machine and provider setup are available on request. */
export function FirstRunSetup(props: FirstRunSetupProps) {
  const { ready, hasWorkspace } = props;
  const record = useSetupRecord();
  // Removing the last project later must never trigger first run.
  const [decided, setDecided] = useState<boolean | null>(null);
  if (ready && decided === null) setDecided(opensSetup(record, hasWorkspace));
  const opens = decided === true && record.status === "none";
  const welcome = isProjectWelcome(record);
  // A project may have finished while the window was reloading, missing its completion event.
  const alreadyStarted =
    ready && hasWorkspace && welcome && record.status === "open" && record.flow !== "replay";
  useEffect(() => {
    if (opens) startFirstRun();
    else if (alreadyStarted) finishSetup("finished");
  }, [opens, alreadyStarted]);
  const open = record.status === "open" && decided !== null && !alreadyStarted;
  return (
    <Dialog open={open}>
      {open && (
        <DialogContent
          key={welcome ? "welcome" : "guided"}
          size="wide"
          showCloseButton={false}
          aria-describedby="setup-description"
          // Let people type immediately. Guided setup focuses the dialog to avoid highlighting a choice.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const dialog = event.currentTarget;
            if (dialog instanceof HTMLElement) {
              const field = welcome && dialog.querySelector("textarea");
              (field || dialog).focus();
            }
          }}
          // Leaving is "Skip setup", never a stray click or Escape meant for a dialog on top.
          onEscapeKeyDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className={
            welcome
              ? "h-dvh max-h-none w-screen max-w-none gap-0 rounded-none bg-background p-0"
              : "h-[min(700px,calc(100dvh-2rem))] max-w-[1080px] flex-row gap-0 overflow-hidden p-0"
          }
        >
          <DialogTitle className="sr-only">Set up Concors</DialogTitle>
          <DialogDescription id="setup-description" className="sr-only">
            {welcome
              ? "Send a message to start a new project, or choose a folder or repository."
              : "Choose where to work and set up your agents."}
          </DialogDescription>
          {welcome ? (
            <ProjectWelcome {...props} />
          ) : (
            <>
              <StepRail
                step={record.step}
                onGoTo={(step) => saveGuidedSetup({ ...rest(record), step })}
              />
              <Steps {...props} record={record} />
            </>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function ProjectWelcome(props: FirstRunSetupProps) {
  const busy = props.newWorkspaceBusy || props.openingFolder;
  return (
    <>
      <ProjectStart
        onWelcomeStart={props.onWelcomeStart}
        onSignIn={props.onWelcomeSignIn}
        disabled={busy}
        onOpenFolder={props.onOpenFolder}
        onClone={props.onClone}
        onNewWorkspace={props.onNewWorkspace}
        message={
          busy ? (
            <p className="text-fg-secondary" role="status">
              Setting up your project…
            </p>
          ) : (
            props.newWorkspaceError && (
              <p className="text-status-danger" role="alert">
                {props.newWorkspaceError}
              </p>
            )
          )
        }
      />
      <div className="absolute top-4 right-4">
        <Button variant="ghost" disabled={busy} onClick={() => finishSetup("skipped")}>
          Skip setup
        </Button>
      </div>
    </>
  );
}

function rest(record: Open): Omit<Open, "status"> {
  const { status: _status, ...kept } = record;
  return kept;
}

function Steps(props: FirstRunSetupProps & { record: Open }) {
  const { record, organization, selectedHost } = props;
  const go = (step: number) => saveGuidedSetup({ ...rest(record), step });
  const next = () => go(record.step + 1);
  const back = () => go(Math.max(0, record.step - 1));
  const skip = () => finishSetup("skipped");
  const team = useTeam();
  // A machine bought or connected in the first step is followed: it is selected as soon as
  // Concors can reach it, and until then the steps that need it say what it is doing.
  const banner =
    record.machineId && organization ? (
      <MachineBanner
        organizationId={organization.id}
        machineId={record.machineId}
        selectedHost={selectedHost}
        onSelectMachine={props.onSelectMachine}
      />
    ) : undefined;
  switch (Math.min(record.step, 4)) {
    case 0:
      return (
        <WhereStep
          record={record}
          organization={organization}
          selectedHost={selectedHost}
          onSignIn={props.onSignIn}
          onChoose={(where, size) =>
            saveGuidedSetup({ ...rest(record), where, ...(size ? { size } : {}) })
          }
          onLocal={() => {
            if (selectedHost.machineId !== LOCAL_HOST.machineId) props.onSelectMachine(LOCAL_HOST);
            saveGuidedSetup({ step: 1, where: "local" });
          }}
          onMachine={(where, machine: Machine) =>
            saveGuidedSetup({ step: 1, where, machineId: machine.id })
          }
          onNext={next}
          onSkip={skip}
        />
      );
    case 1:
      return <AgentsStep banner={banner} onBack={back} onNext={next} onSkip={skip} />;
    case 2:
      return (
        <ProjectStep
          key={selectedHost.machineId}
          banner={banner}
          onOpenFolder={props.onOpenFolder}
          onClone={props.onClone}
          onNewWorkspace={props.onNewWorkspace}
          newWorkspaceBusy={props.newWorkspaceBusy}
          onBack={back}
          onNext={next}
          onSkip={skip}
        />
      );
    case 3:
      return <PhoneStep banner={banner} onBack={back} onNext={next} onSkip={skip} />;
    default:
      return (
        <FirstAgentStep
          banner={banner}
          onSelectProject={props.onSelectProject}
          onNewChat={props.onNewChat}
          onStarted={(projectId, tabId) => {
            finishSetup("finished");
            props.onShowChat(projectId, tabId);
          }}
          onBotCreated={(botId) => {
            finishSetup("finished");
            team.go("agent-bot", botId);
          }}
          onFinish={() => finishSetup("finished")}
          onBack={back}
          onSkip={skip}
        />
      );
  }
}

/** How the machine from the first step is getting on, until Concors is connected to it. */
function MachineBanner({
  organizationId,
  machineId,
  selectedHost,
  onSelectMachine,
}: {
  organizationId: string;
  machineId: string;
  selectedHost: Host;
  onSelectMachine: (host: Host) => void;
}) {
  const machines = useMachines(organizationId, { catalog: false });
  const machine = machines.machines?.find((candidate) => candidate.id === machineId);
  const connectable = !!machine && machineAvailability(machine) === "connectable";
  const selected = selectedHost.machineId === machineId;
  useEffect(() => {
    if (machine && connectable && !selected) onSelectMachine(machineHost(machine));
  }, [machine, connectable, selected, onSelectMachine]);
  if (selected && connectable) return null;
  return (
    <div
      role="status"
      className="mb-5 flex items-center gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm"
    >
      <LoaderCircle className="size-ds-icon-sm shrink-0 animate-spin" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold">
          {machine ? `Setting up ${machine.name}:` : "Setting up"}
        </span>
        {/* "Setting up build-agent: ordering server". The statuses all start with a plain word, so
            lower-casing the first letter keeps a name later on ("waiting for OVH review") intact. */}
        {machine && (
          <span className="text-muted-foreground"> {sentenceTail(describeStatus(machine))}</span>
        )}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">usually a few minutes</span>
    </div>
  );
}

/** A status read on from a colon: its first letter lower-cased, as the rest of the sentence. */
function sentenceTail(status: string | undefined) {
  return status ? status.charAt(0).toLowerCase() + status.slice(1) : "";
}

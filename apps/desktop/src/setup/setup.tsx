import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ProjectStart } from "./project-start";
import { finishSetup, opensSetup, startFirstRun, useSetupRecord } from "./store";
import type { WelcomeStart } from "./welcome-composer";

export interface FirstRunSetupProps {
  /** The selected machine's workspace has loaded, so whether it has workspaces is known. */
  ready: boolean;
  hasWorkspace: boolean;
  onWelcomeStart: WelcomeStart;
  onWelcomeSignIn: (() => void) | undefined;
  newWorkspaceBusy: boolean;
  openingFolder: boolean;
  newWorkspaceError: string | null;
}

/**
 * First run starts with a project: one chat prompt over the whole window. Machines, bots and the
 * phone app are reached from Explore Concors, and agent sign-in from Settings.
 */
export function FirstRunSetup(props: FirstRunSetupProps) {
  const { ready, hasWorkspace } = props;
  const record = useSetupRecord();
  // Removing the last project later must never trigger first run.
  const [decided, setDecided] = useState<boolean | null>(null);
  if (ready && decided === null) setDecided(opensSetup(record, hasWorkspace));
  const opens = decided === true && record.status === "none";
  // A project may have finished while the window was reloading, missing its completion event.
  const alreadyStarted = ready && hasWorkspace && record.status === "open" && !record.replay;
  useEffect(() => {
    if (opens) startFirstRun();
    else if (alreadyStarted) finishSetup("finished");
  }, [opens, alreadyStarted]);
  const open = record.status === "open" && decided !== null && !alreadyStarted;
  const busy = props.newWorkspaceBusy || props.openingFolder;
  return (
    <Dialog open={open}>
      {open && (
        <DialogContent
          size="wide"
          showCloseButton={false}
          aria-describedby="setup-description"
          // Let people type immediately.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const dialog = event.currentTarget;
            if (dialog instanceof HTMLElement) (dialog.querySelector("textarea") ?? dialog).focus();
          }}
          // Leaving is "Skip setup", never a stray click or Escape meant for a dialog on top.
          onEscapeKeyDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className="h-dvh max-h-none w-screen max-w-none gap-0 rounded-none bg-background p-0"
        >
          <DialogTitle className="sr-only">Set up Concors</DialogTitle>
          <DialogDescription id="setup-description" className="sr-only">
            Send a message to start a new project, or choose a folder or repository.
          </DialogDescription>
          <ProjectStart
            onWelcomeStart={props.onWelcomeStart}
            onSignIn={props.onWelcomeSignIn}
            disabled={busy}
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
        </DialogContent>
      )}
    </Dialog>
  );
}

import { ChevronRight, FolderOpen, FolderPlus, GitBranch, Map } from "lucide-react";
import botLauncher from "@/assets/bot-launcher.svg";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { WelcomeComposer, type WelcomeAction } from "./welcome-composer";
import { isProjectWelcome, saveGuidedSetup, useSetupRecord } from "./store";

/** The same project choices on first run and when returning to a machine without projects. */
export function ProjectStart({
  onWelcomeStart,
  onSignIn,
  disabled,
  onOpenFolder,
  onClone,
  onNewWorkspace,
  message,
}: {
  onWelcomeStart?: (action: WelcomeAction, message: string) => void;
  onSignIn?: (() => void) | undefined;
  disabled: boolean;
  onOpenFolder: (trigger: HTMLButtonElement) => void;
  onClone: (trigger: HTMLButtonElement) => void;
  onNewWorkspace: () => void;
  message?: React.ReactNode;
}) {
  const setup = useSetupRecord();
  // After guided setup is paused, Explore offers the saved step. Avoid a competing restart.
  const paused = setup.status === "done" && setup.resume && !isProjectWelcome(setup.resume);
  return (
    <EmptyState
      className={
        onWelcomeStart
          ? "[&>div]:w-full [&>div]:max-w-ds-narrow [&>h2]:text-balance [&>h2]:whitespace-normal"
          : "@container [&>h2]:text-balance [&>h2]:whitespace-normal"
      }
      titleAs="h2"
      graphic={<img src={botLauncher} alt="" className="size-14" />}
      title={onWelcomeStart ? "What should we work on today?" : "What would you like to work on?"}
      action={
        <div className="flex w-full max-w-full flex-col items-center gap-ds-4">
          {onWelcomeStart ? (
            <WelcomeComposer disabled={disabled} onStart={onWelcomeStart} />
          ) : (
            <div className="flex max-w-full flex-col gap-ds-2 @2xl:flex-row @max-2xl:[&>button]:justify-start">
              <Button
                size="xl"
                disabled={disabled}
                onClick={(event) => onOpenFolder(event.currentTarget)}
              >
                <FolderOpen aria-hidden /> Open folder
              </Button>
              <Button
                size="xl"
                variant="secondary"
                disabled={disabled}
                onClick={(event) => onClone(event.currentTarget)}
              >
                <GitBranch aria-hidden /> Clone repository
              </Button>
              <Button size="xl" variant="secondary" disabled={disabled} onClick={onNewWorkspace}>
                <FolderPlus aria-hidden /> New project
              </Button>
            </div>
          )}
          {message}
          {onSignIn ? (
            <Button variant="link" onClick={onSignIn} disabled={disabled}>
              Sign in
            </Button>
          ) : (
            !paused && (
              <Button
                variant="ghost"
                className="text-fg-secondary"
                disabled={disabled}
                onClick={() => saveGuidedSetup({ step: 0 })}
              >
                <Map aria-hidden />
                Set up Concors
                <ChevronRight aria-hidden />
              </Button>
            )
          )}
        </div>
      }
    />
  );
}

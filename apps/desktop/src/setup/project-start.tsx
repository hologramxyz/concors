import { ChevronRight, FolderOpen, FolderPlus, GitBranch, Map } from "lucide-react";
import botLauncher from "@/assets/bot-launcher.svg";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { saveGuidedSetup } from "./store";

/** The same project choices on first run and when returning to a machine without projects. */
export function ProjectStart({
  welcome = false,
  disabled,
  onOpenFolder,
  onClone,
  onNewWorkspace,
  message,
}: {
  welcome?: boolean;
  disabled: boolean;
  onOpenFolder: (trigger: HTMLButtonElement) => void;
  onClone: (trigger: HTMLButtonElement) => void;
  onNewWorkspace: () => void;
  message?: React.ReactNode;
}) {
  return (
    <EmptyState
      titleAs="h2"
      graphic={<img src={botLauncher} alt="" className="size-14" />}
      title={welcome ? "Welcome to Concors" : "Start working on this machine"}
      description="Open a project, then ask an agent to fix a bug or write tests."
      action={
        <div className="flex max-w-full flex-col items-center gap-ds-4">
          <div className="flex max-w-full flex-wrap justify-center gap-ds-2">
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
          {message}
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
        </div>
      }
    />
  );
}

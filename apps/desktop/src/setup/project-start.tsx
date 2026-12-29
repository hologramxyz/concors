import { ChevronRight, Map } from "lucide-react";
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
  message,
}: {
  onWelcomeStart: (action: WelcomeAction, message: string) => void;
  onSignIn?: (() => void) | undefined;
  disabled: boolean;
  message?: React.ReactNode;
}) {
  const setup = useSetupRecord();
  // After guided setup is paused, Explore offers the saved step. Avoid a competing restart.
  const paused = setup.status === "done" && setup.resume && !isProjectWelcome(setup.resume);
  return (
    <EmptyState
      className="[&>div]:w-full [&>div]:max-w-ds-narrow [&>h2]:text-balance [&>h2]:whitespace-normal"
      titleAs="h2"
      graphic={<img src={botLauncher} alt="" className="size-14" />}
      title="What should we work on today?"
      action={
        <div className="flex w-full max-w-full flex-col items-center gap-ds-4">
          <WelcomeComposer disabled={disabled} onStart={onWelcomeStart} />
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

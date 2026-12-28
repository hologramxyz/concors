import { useState } from "react";
import { Cloud, CloudMoon, FolderOpen, Laptop, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingsCard } from "@/views/settings-primitives";

export type CloudSetup = "rent" | "connect";

export function MachineChoices({
  guest = false,
  onOpenFolder,
  onSelectLocal,
  onContinue,
  canRent = true,
  canConnect = true,
}: {
  guest?: boolean;
  onOpenFolder: (() => void) | undefined;
  onSelectLocal?: (() => void) | undefined;
  onContinue: (choice: CloudSetup) => void;
  canRent?: boolean;
  canConnect?: boolean;
}) {
  const [options, setOptions] = useState(false);
  const [choice, setChoice] = useState<CloudSetup>("rent");
  return (
    <>
      <h3 className="mb-ds-4 text-xl font-medium">Where should your agent work?</h3>
      <div className="@container">
        <div className="grid gap-ds-4 @lg:grid-cols-2">
          <SettingsCard className="flex flex-col items-start gap-ds-2 p-ds-6">
            <Laptop aria-hidden="true" className="mb-ds-3 size-ds-icon-lg text-fg-secondary" />
            <h4 className="text-lg font-medium">This computer</h4>
            <p className="mb-ds-4 flex-1 text-ui text-fg-secondary">
              Open a local folder. Keep this computer awake and Concors open.
            </p>
            {(onOpenFolder || onSelectLocal) && (
              <Button size="lg" onClick={onOpenFolder ?? onSelectLocal}>
                <FolderOpen />
                {onOpenFolder ? "Open folder" : "Use this computer"}
              </Button>
            )}
          </SettingsCard>
          <SettingsCard className="flex flex-col items-start gap-ds-2 p-ds-6">
            <CloudMoon aria-hidden="true" className="mb-ds-3 size-ds-icon-lg text-fg-secondary" />
            <h4 className="text-lg font-medium">In the cloud</h4>
            <p className="mb-ds-4 flex-1 text-ui text-fg-secondary">
              Keep working while this computer sleeps.{guest && " Sign in to set it up."}
            </p>
            <Button
              variant="secondary"
              size="lg"
              disabled={!canRent && !canConnect}
              onClick={() => {
                if (!canRent) setChoice("connect");
                setOptions(true);
              }}
            >
              See options
            </Button>
          </SettingsCard>
        </div>
      </div>
      <Dialog open={options} onOpenChange={setOptions}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cloud machines</DialogTitle>
            <DialogDescription>
              {guest
                ? "Choose how to run your agents, then sign in to continue."
                : "Choose how to run your agents."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-ds-2">
            {(
              [
                [
                  "rent",
                  Cloud,
                  "Rent a Concors machine",
                  "Review the monthly price before you order.",
                ],
                [
                  "connect",
                  Server,
                  "Connect your own server",
                  "Run a setup command in your server’s terminal.",
                ],
              ] as const
            ).map(([value, Icon, label, description]) => (
              <label
                key={value}
                className="flex cursor-pointer items-center gap-ds-3 rounded-ds-md p-ds-3 hover:bg-fill-hover has-checked:bg-fill-control"
              >
                <Icon className="size-ds-icon-lg shrink-0" aria-hidden="true" />
                <span className="flex-1 text-ui">
                  <span className="block font-medium">{label}</span>
                  <span className="text-fg-secondary">{description}</span>
                </span>
                <input
                  type="radio"
                  className="accent-current"
                  name="cloud-machine"
                  disabled={value === "rent" ? !canRent : !canConnect}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                />
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOptions(false)}>
              Cancel
            </Button>
            <Button
              disabled={choice === "rent" ? !canRent : !canConnect}
              onClick={() => {
                setOptions(false);
                onContinue(choice);
              }}
            >
              {guest ? "Sign in" : "Continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

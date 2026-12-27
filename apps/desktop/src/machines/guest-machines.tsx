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
import { Section, SettingsCard } from "@/views/settings-primitives";

export type CloudSetup = "rent" | "connect";

export function GuestMachines({
  onOpenFolder,
  onSignIn,
}: {
  onOpenFolder: (() => void) | undefined;
  onSignIn: (choice: CloudSetup) => void;
}) {
  const [options, setOptions] = useState(false);
  const [choice, setChoice] = useState<CloudSetup>("rent");
  return (
    <Section title="Machines">
      <h3 className="mb-ds-4 text-xl font-medium">Where should your agent work?</h3>
      <div className="@container">
        <div className="grid gap-ds-4 @lg:grid-cols-2">
          <SettingsCard className="flex flex-col items-start gap-ds-2 p-ds-6">
            <Laptop aria-hidden="true" className="mb-ds-3 size-ds-icon-lg text-fg-secondary" />
            <h4 className="text-lg font-medium">This computer</h4>
            <p className="mb-ds-4 flex-1 text-ui text-fg-secondary">
              Open a local folder. Keep this computer awake and Concors open.
            </p>
            {onOpenFolder && (
              <Button size="lg" onClick={onOpenFolder}>
                <FolderOpen />
                Open folder
              </Button>
            )}
          </SettingsCard>
          <SettingsCard className="flex flex-col items-start gap-ds-2 p-ds-6">
            <CloudMoon aria-hidden="true" className="mb-ds-3 size-ds-icon-lg text-fg-secondary" />
            <h4 className="text-lg font-medium">In the cloud</h4>
            <p className="mb-ds-4 flex-1 text-ui text-fg-secondary">
              Keep working while this computer sleeps. Sign in to set it up.
            </p>
            <Button variant="secondary" size="lg" onClick={() => setOptions(true)}>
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
              Choose how to run your agents, then sign in to continue.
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
            <Button onClick={() => onSignIn(choice)}>Sign in</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

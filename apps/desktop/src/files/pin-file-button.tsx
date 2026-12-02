import { useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { filePin, useArtifactPins } from "@/host/artifact-pins";
import type { OpenFile } from "./context";

/**
 * Pins a file to the sidebar's Artifacts, or unpins it, from its toolbar. Only a file of its
 * workspace's own folder: a pin names it by its path from there, so the same file opens on every
 * device. Hidden where the daemon keeps no pins.
 */
export function PinFileButton({ file }: { file: OpenFile }) {
  const pins = useArtifactPins();
  const [failed, setFailed] = useState(false);
  const project = pins.workspace?.projects.find((item) => item.id === file.projectId);
  if (!pins.supported || !project || project.directory !== file.directory) return null;
  const pinned = filePin(project, file.path);
  const label = failed
    ? "Could not change the pin. Try again."
    : pinned
      ? "Unpin"
      : "Pin to Artifacts";
  return (
    <SidebarTooltip place="title-bar" content={label}>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={pinned ? `Unpin ${file.path}` : `Pin ${file.path}`}
        aria-pressed={!!pinned}
        onClick={() => {
          setFailed(false);
          void (
            pinned ? pins.unpin(project.id, pinned.id) : pins.pinFile(project.id, file.path)
          ).catch(() => setFailed(true));
        }}
      >
        {pinned ? <PinOff /> : <Pin />}
      </Button>
    </SidebarTooltip>
  );
}

import { useEffect, useState } from "react";
import { Check, Download, LoaderCircle } from "lucide-react";

import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { canSaveFiles, saveAttachment, type FileToSave } from "@/tauri";
import { downloadName } from "./download-name";

/**
 * Saving a file from a preview, with its progress for the button and any error for the dialog.
 * With `lazy`, the button shows before the file is loaded, beside it in the message, and loads it
 * when pressed.
 */
export function useSave(
  file: FileToSave | null,
  lazy?: {
    name: string;
    load: () => Promise<FileToSave>;
    className: string;
    onError: () => void;
  },
) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const save = async () => {
    const load = file ? async () => file : lazy?.load;
    if (!load || state === "saving") return;
    setState("saving");
    setError(null);
    try {
      const target = await load();
      await saveAttachment({ ...target, name: downloadName(target.name, target.mime) });
      setState("saved");
    } catch (cause) {
      setState("idle");
      setError(cause instanceof Error ? cause.message : String(cause));
      lazy?.onError();
    }
  };
  const name = file?.name ?? lazy?.name;
  const button = name ? (
    <SidebarTooltip
      place={lazy ? "above" : "title-bar"}
      content={state === "saved" ? (canSaveFiles ? "Saved to Downloads" : "Saved") : "Download"}
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Download ${name}`}
        className={lazy?.className}
        disabled={state === "saving"}
        onClick={() => void save()}
      >
        {state === "saving" ? (
          <LoaderCircle className="size-ds-icon-sm animate-spin" />
        ) : state === "saved" ? (
          <Check className="size-ds-icon-sm" />
        ) : (
          <Download className="size-ds-icon-sm" />
        )}
      </Button>
    </SidebarTooltip>
  ) : null;
  return { button, error, save, state };
}

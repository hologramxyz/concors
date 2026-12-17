import { carriesProjectFiles } from "@/files/dropped-files";
import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import { carriesFiles } from "./file-drops";

/**
 * Takes files dropped anywhere on the pane around `inside`, so a chat accepts them over its
 * messages and title as well as its composer. Split panes each take their own. Outside a pane, only
 * `inside` itself does. While `enabled` is false the window refuses the drop (see file-drops.ts).
 * Returns the area while files are held over it, to draw the hint on.
 */
export function useFileDrop(
  inside: RefObject<HTMLElement | null>,
  enabled: boolean,
  onDrop: (data: DataTransfer) => void,
  kind: "files" | "paths" = "files",
) {
  const [over, setOver] = useState<HTMLElement | null>(null);
  const accepts = useEffectEvent(
    (event: DragEvent) =>
      enabled &&
      (kind === "paths"
        ? carriesProjectFiles(event.dataTransfer)
        : carriesFiles(event.dataTransfer) && !carriesProjectFiles(event.dataTransfer)),
  );
  const take = useEffectEvent(onDrop);
  useEffect(() => {
    // File tree drags insert text at the composer. External files attach anywhere on this pane.
    const area =
      kind === "paths"
        ? inside.current
        : (inside.current?.closest<HTMLElement>("[data-pane-id]") ?? inside.current);
    if (!area) return;
    const reset = () => setOver(null);
    const contains = (target: EventTarget | null) =>
      target instanceof Node && area.contains(target);
    const leave = (event: DragEvent) => {
      if (!contains(event.relatedTarget)) reset();
    };
    const hover = (event: DragEvent) => {
      if (!accepts(event)) return;
      // A file can be released before the browser dispatches its first dragover.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setOver(area);
    };
    const outside = (event: DragEvent) => {
      if (!contains(event.target)) reset();
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") reset();
    };
    const drop = (event: DragEvent) => {
      reset();
      if (!accepts(event) || !event.dataTransfer) return;
      event.preventDefault();
      take(event.dataTransfer);
    };
    // A stream update can remove a hovered node before it dispatches dragleave.
    window.addEventListener("dragover", outside, true);
    window.addEventListener("dragend", reset, true);
    window.addEventListener("drop", reset, true);
    window.addEventListener("blur", reset);
    window.addEventListener("keydown", cancel, true);
    area.addEventListener("dragenter", hover);
    area.addEventListener("dragleave", leave);
    area.addEventListener("dragover", hover);
    area.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", outside, true);
      window.removeEventListener("dragend", reset, true);
      window.removeEventListener("drop", reset, true);
      window.removeEventListener("blur", reset);
      window.removeEventListener("keydown", cancel, true);
      area.removeEventListener("dragenter", hover);
      area.removeEventListener("dragleave", leave);
      area.removeEventListener("dragover", hover);
      area.removeEventListener("drop", drop);
    };
  }, [inside, kind]);
  return enabled ? over : null;
}

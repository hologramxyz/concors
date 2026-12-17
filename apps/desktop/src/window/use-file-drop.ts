import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import { carriesFiles } from "./file-drops";

/** Longer than the 350 ms a browser may leave between two dragovers of a still pointer. */
const STILL_HERE_MS = 500;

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
) {
  const [over, setOver] = useState<HTMLElement | null>(null);
  const accepts = useEffectEvent((event: DragEvent) => enabled && carriesFiles(event.dataTransfer));
  const take = useEffectEvent(onDrop);
  useEffect(() => {
    const area = inside.current?.closest<HTMLElement>("[data-pane-id]") ?? inside.current;
    if (!area) return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      clearTimeout(leaving);
      setOver(null);
    };
    // Entering has to be accepted too: a file let go before the next dragover is otherwise the
    // browser's, which opens it.
    const hover = (event: DragEvent) => {
      if (!accepts(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      clearTimeout(leaving);
      setOver(area);
    };
    // Fires for every child the pointer crosses, and never for one removed under it, so these are
    // not counted. Where the pointer went is missing in WebKit and for a cancelled drag; a drag
    // still here says so again well within the wait.
    const leave = (event: DragEvent) => {
      const to = event.relatedTarget;
      if (to instanceof Node && area.contains(to)) return;
      clearTimeout(leaving);
      if (to) clear();
      else leaving = setTimeout(clear, STILL_HERE_MS);
    };
    const drop = (event: DragEvent) => {
      clear();
      if (!accepts(event) || !event.dataTransfer) return;
      event.preventDefault();
      take(event.dataTransfer);
    };
    area.addEventListener("dragenter", hover);
    area.addEventListener("dragleave", leave);
    area.addEventListener("dragover", hover);
    area.addEventListener("drop", drop);
    return () => {
      clearTimeout(leaving);
      area.removeEventListener("dragenter", hover);
      area.removeEventListener("dragleave", leave);
      area.removeEventListener("dragover", hover);
      area.removeEventListener("drop", drop);
    };
  }, [inside]);
  return over;
}

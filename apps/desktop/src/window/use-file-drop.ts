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
) {
  const [over, setOver] = useState<HTMLElement | null>(null);
  const accepts = useEffectEvent((event: DragEvent) => enabled && carriesFiles(event.dataTransfer));
  const take = useEffectEvent(onDrop);
  useEffect(() => {
    const area = inside.current?.closest<HTMLElement>("[data-pane-id]") ?? inside.current;
    if (!area) return;
    // dragenter and dragleave fire for every child the pointer crosses, so count them.
    let depth = 0;
    const enter = (event: DragEvent) => {
      if (!accepts(event)) return;
      depth++;
      setOver(area);
    };
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer) || depth === 0) return;
      if (--depth === 0) setOver(null);
    };
    const hover = (event: DragEvent) => {
      if (!accepts(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setOver(null);
      if (!accepts(event) || !event.dataTransfer) return;
      event.preventDefault();
      take(event.dataTransfer);
    };
    area.addEventListener("dragenter", enter);
    area.addEventListener("dragleave", leave);
    area.addEventListener("dragover", hover);
    area.addEventListener("drop", drop);
    return () => {
      area.removeEventListener("dragenter", enter);
      area.removeEventListener("dragleave", leave);
      area.removeEventListener("dragover", hover);
      area.removeEventListener("drop", drop);
    };
  }, [inside]);
  return over;
}

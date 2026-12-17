import { useId, useState, type KeyboardEvent } from "react";
import type { FoundFile } from "@concors/protocol";

/**
 * The list under the search field. The cursor stays in the field, so the arrows and Enter are
 * handled there with `onKeyDown`, and the field names the highlighted row for screen readers.
 */
export function useFindList(
  files: readonly FoundFile[],
  listKey: string,
  onOpen: (path: string) => void,
) {
  const id = useId();
  const [highlight, setHighlight] = useState({ key: listKey, index: 0 });
  const index = highlight.key === listKey ? Math.min(highlight.index, files.length - 1) : 0;
  const move = (next: number) => {
    setHighlight({ key: listKey, index: next });
    document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  return {
    id,
    index,
    active: files.length ? `${id}-${index}` : undefined,
    highlight: (next: number) => setHighlight({ key: listKey, index: next }),
    onOpen,
    /** True when the key was for the list. */
    onKeyDown: (event: KeyboardEvent) => {
      const file = files[index];
      if (!file) return false;
      if (event.key === "ArrowDown") move((index + 1) % files.length);
      else if (event.key === "ArrowUp") move((index - 1 + files.length) % files.length);
      else if (event.key === "Enter") onOpen(file.path);
      else return false;
      event.preventDefault();
      return true;
    },
  };
}
export type FindList = ReturnType<typeof useFindList>;

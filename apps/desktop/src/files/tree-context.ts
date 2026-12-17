import { createContext, useContext } from "react";
import type { FileEntry, WorkspaceProject } from "@concors/protocol";
import type { DirectoryListing } from "./directory-cache";
import type { TreeStore } from "./tree-store";
import type { ProjectChanges } from "./use-changes";

/** One row's height, which is also how far apart pinned folders sit. */
export const ROW_HEIGHT = 30;
/** Folders pinned at the top at once; deeper ones scroll away, or they would fill a short panel. */
export const MAX_PINNED = 5;
export const rowIndent = (depth: number) => 12 + Math.min(depth, 12) * 14;

/** A name being typed in the tree: a new entry in a folder, or another name for one. */
export type Naming =
  | { kind: "create"; entryKind: "file" | "directory"; folder: string }
  | { kind: "rename"; entryKind: "file" | "directory"; path: string };

export interface TreeState {
  project: WorkspaceProject;
  store: TreeStore;
  showHidden: boolean;
  /** Only for machines that cannot search: keeps loaded files whose name has these letters. */
  filter: string;
  searchable: boolean;
  generation: number;
  activePath: string | null;
  changes: ProjectChanges;
  naming: Naming | null;
  compact: boolean;
  canCreate: boolean;
  peek(path: string): DirectoryListing | undefined;
  /** Rows changed: bring the one that was asked for into view, if it is there now. */
  settle(): void;
  checkName(value: string): { error?: string; hint?: string };
  submitName(value: string): Promise<void>;
  cancelName(): void;
}
export const TreeContext = createContext<TreeState | null>(null);
export function useTree() {
  const state = useContext(TreeContext);
  if (!state) throw new Error("File tree context is missing");
  return state;
}

export const isOpenable = (kind: FileEntry["kind"] | "deleted") =>
  kind === "file" || kind === "directory";

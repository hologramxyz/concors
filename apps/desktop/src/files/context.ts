import { createContext, useContext } from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import type { WorkspaceProject, WorkspaceSnapshot } from "@concors/protocol";
import type { FileSidebarState } from "./sidebar-state";
import type { FileDocument } from "./document";
import type { FileLocation } from "./links";
import type { DirectoryCache } from "./directory-cache";
import type { TreeStore } from "./tree-store";

export interface OpenFile {
  id: string;
  scope: string;
  projectId: string;
  directory: string;
  path: string;
  document: FileDocument;
  location: FileLocation;
  navigation: number;
}
/**
 * A web page an agent attached, opened in a tab beside the project's files. It is held whole in
 * memory, since an attachment has no path in the project to read it back from.
 */
export interface PageToOpen {
  kind?: "attachment";
  id: string;
  name: string;
  mime: string;
  /** The page, base64. */
  data: string;
}
export interface BrowserPage {
  kind: "browser";
  id: string;
  name: string;
}
export type OpenPage = (PageToOpen | BrowserPage) & { scope: string };
interface FilesState {
  directories: DirectoryCache;
  sidebar: FileSidebarState;
  files: OpenFile[];
  pages: OpenPage[];
  openPage(scope: string, page: PageToOpen | BrowserPage): void;
  closePage(page: OpenPage): void;
  active: Record<string, string | null>;
  open(project: WorkspaceProject, location: FileLocation): void;
  select(scope: string, id: string | null): void;
  close(file: OpenFile): void;
  /** Paths opened in a scope this session, latest first. Never kept on disk. */
  recent: Record<string, readonly string[]>;
  /** The tree of a project's folder as it was left. */
  tree(scope: string, directory: string): TreeStore;
  /** Whether nothing is being saved in these files, and any unsaved changes may be lost. */
  mayRemove(scope: string, directory: string, paths: readonly string[]): Promise<boolean>;
  /** Files below `from` are now below `to`: their tabs and drafts follow. */
  moved(scope: string, directory: string, from: string, to: string): void;
  /** Closes the tabs of deleted files. */
  removed(scope: string, directory: string, paths: readonly string[]): void;
}
export const FilesContext = createContext<FilesState | null>(null);
/** Resolves a link to an opener for a file in the current project, or null when it has none. */
export const FileLinkContext = createContext<
  ((href: string, sourcePath?: string) => (() => void) | null) | null
>(null);
/** The project file a link names, for acting on it without opening it (downloading it). */
export interface FileLinkTarget {
  projectId: string;
  epoch: string;
  directory: string;
  path: string;
}
export const FileLinkTargetContext = createContext<
  ((href: string, sourcePath?: string) => FileLinkTarget | null) | null
>(null);
/** Opens an attached page in a tab of the project it was sent in; null where there is none. */
export const PageTabContext = createContext<((page: PageToOpen) => void) | null>(null);
export function useFiles() {
  const state = useContext(FilesContext);
  if (!state) throw new Error("File provider is missing");
  return state;
}
export function fileScope(machineId: string, epoch: string, projectId: string) {
  return `${machineId}:${epoch}:${projectId}`;
}

const lastWorkspaces = new WeakMap<DaemonConnection, WorkspaceSnapshot>();
/**
 * The live workspace, or the last one seen while the connection is being restored, so file
 * scopes (and the trees keyed by them) stay put through a reconnect.
 */
export function knownWorkspace(connection: DaemonConnection | null): WorkspaceSnapshot | null {
  if (!connection) return null;
  const live = connection.workspace;
  if (live) lastWorkspaces.set(connection, live);
  return live ?? lastWorkspaces.get(connection) ?? null;
}
/** The folders of the projects a chat's paths belong to, for writing those paths shorter. */
export const ProjectRootsContext = createContext<readonly string[]>([]);

import { useContext, useEffect, useRef, useState } from "react";
import {
  FILE_MANAGE_CAPABILITY,
  type FileOperation,
  type FileResult,
  type WorkspaceProject,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { saveFile } from "@/tauri";
import { useFiles } from "./context";
import { downloadProjectFile } from "./download";
import type { DroppedFile } from "./dropped-files";
import { baseName, isWithin, joinPath, parentOf, topmost } from "./paths";
import { useFilePrompts } from "./prompts";
import type { TreeStore } from "./tree-store";

/** What the bar at the bottom of the panel says about the last action. */
export interface FileNotice {
  text: string;
  kind: "done" | "working" | "error";
  undo?: () => Promise<void>;
}
const NOTICE_MS = 10_000;
/** Copied side by side: enough to keep a slow link busy, few enough to leave it usable. */
const UPLOADS_AT_ONCE = 3;

type WithoutTarget<Operation> = Operation extends unknown
  ? Omit<Operation, "projectId" | "directory" | "epoch">
  : never;

/** Everything the tree does to files on the machine, each saying what it did and how to undo it. */
export function useFileActions(
  project: WorkspaceProject,
  scope: string,
  store: TreeStore,
  refresh: () => void,
) {
  const connection = useContext(TerminalConnectionContext);
  const files = useFiles();
  const prompts = useFilePrompts();
  const [notice, setNotice] = useState<FileNotice | null>(null);
  const working = useRef(false);
  useEffect(() => {
    if (!notice || notice.kind === "working") return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const capabilities =
    connection?.state.status === "ready" ? (connection.state.daemon.capabilities ?? []) : [];
  const canCreate = capabilities.includes("project-file-create");
  const canManage = capabilities.includes(FILE_MANAGE_CAPABILITY);

  const request = async (
    operation: WithoutTarget<FileOperation>,
  ): Promise<FileResult["outcome"]> => {
    const workspace = connection?.workspace;
    if (!workspace || connection.state.status !== "ready")
      throw new Error("Reconnect to this machine to change its files.");
    const { outcome } = await connection.requestFile(
      {
        ...operation,
        projectId: project.id,
        directory: project.directory,
        epoch: workspace.epoch,
      } as FileOperation,
      crypto.randomUUID(),
    );
    if (outcome.status === "error" || outcome.status === "conflict")
      throw new Error(outcome.message);
    return outcome;
  };
  /** One change at a time: the second of two quick moves would act on paths the first replaced. */
  const run = async (action: () => Promise<FileNotice | null>) => {
    if (working.current) return;
    working.current = true;
    try {
      setNotice(await action());
    } catch (cause) {
      setNotice({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not change this file.",
      });
    } finally {
      working.current = false;
      refresh();
    }
  };

  const relocate = async (from: string, to: string) => {
    const outcome = await request({ kind: "move", path: from, to });
    if (outcome.status !== "moved") throw new Error("Could not move this file.");
    files.moved(scope, project.directory, from, to);
    store.moved(from, to);
  };
  const isSaving = (paths: readonly string[]) =>
    files.files.some(
      (file) =>
        file.scope === scope &&
        file.directory === project.directory &&
        file.document.getSnapshot().busy &&
        paths.some((path) => isWithin(path, file.path)),
    );
  const named = (paths: readonly string[]) =>
    paths.length === 1 && paths[0] ? baseName(paths[0]) : `${paths.length} items`;
  const folderName = (folder: string) => (folder ? baseName(folder) : project.name);

  return {
    canCreate,
    canManage,
    canReceive: canManage && !!connection?.uploads,
    notice,
    dismiss: () => setNotice(null),
    say: (text: string) => setNotice({ kind: "error", text }),
    undo: (undo: () => Promise<void>) =>
      void run(async () => {
        await undo();
        return null;
      }),

    /** Throws what the machine said, for the name field to show. */
    create: async (path: string, kind: "file" | "directory") => {
      const outcome = await request({
        kind: "create",
        path,
        entryKind: kind,
        ...(canManage ? { parents: true } : {}),
      });
      if (outcome.status !== "created") throw new Error("Could not create this.");
      refresh();
      return outcome.entry;
    },
    rename: async (path: string, name: string) => {
      const to = joinPath(parentOf(path), name);
      if (to === path) return;
      if (/[\\/]/.test(name)) throw new Error("A name cannot contain a slash. Drag it to move it.");
      if (isSaving([path])) throw new Error("Wait for the file to finish saving.");
      await relocate(path, to);
      store.want("focus", to);
      refresh();
      setNotice({
        kind: "done",
        text: `Renamed to ${name}`,
        undo: () => relocate(to, path),
      });
    },
    move: (paths: readonly string[], folder: string) => {
      const moves = topmost(paths)
        .filter((path) => parentOf(path) !== folder && !isWithin(path, folder))
        .map((path) => ({ from: path, to: joinPath(folder, baseName(path)) }));
      if (!moves.length) return;
      void run(async () => {
        if (isSaving(paths)) throw new Error("Wait for the file to finish saving.");
        const done: typeof moves = [];
        const undo = async () => {
          for (const move of done.toReversed()) await relocate(move.to, move.from);
        };
        for (const move of moves) {
          try {
            await relocate(move.from, move.to);
          } catch (cause) {
            if (!done.length) throw cause;
            return {
              kind: "error",
              text: `Moved ${done.length} of ${moves.length}. ${baseName(move.from)}: ${cause instanceof Error ? cause.message : "could not be moved."}`,
              undo,
            };
          }
          done.push(move);
        }
        if (folder) store.expand([folder]);
        return {
          kind: "done",
          text: `Moved ${named(moves.map((move) => move.from))} to ${folderName(folder)}`,
          undo,
        };
      });
    },
    copy: (paths: readonly string[], folder: string) =>
      void run(async () => {
        const copies = topmost(paths).filter((path) => !isWithin(path, folder));
        for (const path of copies)
          await request({ kind: "copy", path, to: joinPath(folder, baseName(path)) });
        if (folder) store.expand([folder]);
        return { kind: "done", text: `Copied ${named(copies)} to ${folderName(folder)}` };
      }),
    remove: (paths: readonly string[], hasFolder: boolean) =>
      void run(async () => {
        const removing = topmost(paths);
        if (!(await files.mayRemove(scope, project.directory, removing))) return null;
        if (
          (hasFolder || removing.length > 1) &&
          !(await prompts.confirm(
            removing.length === 1
              ? `Delete the folder ${named(removing)} and everything in it?`
              : `Delete ${named(removing)}?`,
            "Delete files",
          ))
        )
          return null;
        const trash: string[] = [];
        const undo = async () => {
          for (const trashId of trash.toReversed())
            await request({ kind: "restore", path: "", trashId });
        };
        for (const path of removing) {
          try {
            const outcome = await request({ kind: "delete", path });
            if (outcome.status !== "deleted") throw new Error("Could not delete this file.");
            trash.push(outcome.trashId);
          } catch (cause) {
            if (!trash.length) throw cause;
            return {
              kind: "error",
              text: `Deleted ${trash.length} of ${removing.length}. ${baseName(path)}: ${cause instanceof Error ? cause.message : "could not be deleted."}`,
              undo,
            };
          }
          files.removed(scope, project.directory, [path]);
          store.removed([path]);
        }
        return { kind: "done", text: `Deleted ${named(removing)}`, undo };
      }),
    /** Copies files from this computer into a folder, asking once before replacing any. */
    receive: (dropped: Promise<DroppedFile[]>, folder: string) =>
      void run(async () => {
        const list = await dropped;
        if (!connection || !list.length) return null;
        let finished = 0;
        const progress = () =>
          setNotice({
            kind: "working",
            text:
              list.length === 1 && list[0]
                ? `Copying ${baseName(list[0].path)}…`
                : `Copying ${Math.min(finished + 1, list.length)} of ${list.length} files…`,
          });
        progress();
        const taken: { path: string; uploadId: string }[] = [];
        const staged = new Set<string>();
        const queue = [...list];
        const worker = async () => {
          for (let next = queue.shift(); next; next = queue.shift()) {
            const path = joinPath(folder, next.path);
            const { uploadId } = await connection.upload(next.file, {
              name: baseName(next.path).slice(-200),
              mime: next.file.type.slice(0, 100),
            });
            staged.add(uploadId);
            const outcome = await request({ kind: "import", path, uploadId });
            if (outcome.status === "exists") taken.push({ path, uploadId });
            finished++;
            progress();
          }
        };
        let skipped = 0;
        try {
          await Promise.all(Array.from({ length: UPLOADS_AT_ONCE }, worker));
          if (taken.length) {
            const replace = await prompts.confirm(
              taken.length === 1 && taken[0]
                ? `${taken[0].path} already exists. Replace it?`
                : `${taken.length} of these files already exist in ${folderName(folder)}. Replace them?`,
              "Replace files",
            );
            if (replace)
              for (const { path, uploadId } of taken)
                await request({ kind: "import", path, uploadId, replace: true });
            else skipped = taken.length;
          }
        } finally {
          queue.length = 0;
          // The machine copied what it was given, so what it was sent is no longer needed.
          for (const uploadId of staged)
            void connection
              .requestUpload({ kind: "cancel", uploadId }, crypto.randomUUID())
              .catch(() => undefined);
        }
        if (folder) store.expand([folder]);
        const copied = list.length - skipped;
        if (!copied) return null;
        return {
          kind: "done",
          text: `Copied ${copied === 1 && list.length === 1 && list[0] ? baseName(list[0].path) : `${copied} ${copied === 1 ? "file" : "files"}`} to ${folderName(folder)}`,
        };
      }),
    download: (paths: readonly string[]) =>
      void run(async () => {
        const workspace = connection?.workspace;
        if (!connection || !workspace) throw new Error("Reconnect to download files.");
        for (const path of paths) {
          setNotice({ kind: "working", text: `Downloading ${baseName(path)}…` });
          const data = await downloadProjectFile(connection, {
            projectId: project.id,
            directory: project.directory,
            epoch: workspace.epoch,
            path,
          });
          await saveFile({ name: baseName(path), mime: "application/octet-stream", data });
        }
        return { kind: "done", text: `Saved ${named(paths)} to Downloads` };
      }),
  };
}
export type FileActions = ReturnType<typeof useFileActions>;

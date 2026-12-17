import { MAX_UPLOAD_BYTES } from "@concors/protocol";
import { joinPath } from "./paths";

/** Rows dragged out of the file tree, as `DraggedFiles`. Only its presence is known until a drop. */
export const DRAGGED_FILES = "application/x-concors-files";
export interface DraggedFiles {
  projectId: string;
  directory: string;
  paths: string[];
}
export const carriesProjectFiles = (data: Pick<DataTransfer, "types"> | null) =>
  !!data && Array.from(data.types).includes(DRAGGED_FILES);
export function readDraggedFiles(data: DataTransfer): DraggedFiles | null {
  try {
    const value: unknown = JSON.parse(data.getData(DRAGGED_FILES));
    if (!value || typeof value !== "object") return null;
    const { projectId, directory, paths } = value as Partial<Record<keyof DraggedFiles, unknown>>;
    return typeof projectId === "string" &&
      typeof directory === "string" &&
      Array.isArray(paths) &&
      paths.every((path) => typeof path === "string")
      ? { projectId, directory, paths }
      : null;
  } catch {
    return null;
  }
}

export interface DroppedFile {
  /** Where it goes below the folder it was dropped on. */
  path: string;
  file: File;
}
const MAX_DROPPED_FILES = 1000;
/** Written by the system in every folder it has shown; nobody means to copy them. */
const SYSTEM_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

/**
 * The files in a drop from the computer, with those inside dropped folders. Call it in the drop
 * handler itself: the browser empties the list as soon as the handler returns.
 */
export function droppedFiles(data: DataTransfer): Promise<DroppedFile[]> {
  const entries: FileSystemEntry[] = [];
  const files: DroppedFile[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry();
    if (entry) entries.push(entry);
    else {
      const file = item.getAsFile();
      if (file) files.push({ path: file.name, file });
    }
  }
  return readEntries(entries, files);
}

async function readEntries(entries: FileSystemEntry[], files: DroppedFile[]) {
  const read = async (entry: FileSystemEntry, folder: string): Promise<void> => {
    if (SYSTEM_FILES.has(entry.name)) return;
    const path = joinPath(folder, entry.name);
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // It answers with at most a hundred at a time, and with none once it is done.
      for (;;) {
        const inside = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (!inside.length) return;
        for (const child of inside) await read(child, path);
      }
    }
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    if (file.size > MAX_UPLOAD_BYTES)
      throw new Error(
        `${entry.name} is larger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB, the most that can be copied here.`,
      );
    files.push({ path, file });
    if (files.length > MAX_DROPPED_FILES)
      throw new Error("That is more than 1,000 files. Drop fewer at a time, or zip them first.");
  };
  for (const entry of entries) await read(entry, "");
  return files;
}

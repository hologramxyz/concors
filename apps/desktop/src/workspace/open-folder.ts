import { parentPath } from "./folder-path";

/**
 * Where the system's folder window starts: the folder that holds the workspace added last on this
 * computer, when there is one; else undefined, which the system takes as home.
 */
export function systemWindowStart(
  workspace: { projects: readonly { directory: string }[] } | null | undefined,
): string | undefined {
  const latest = workspace?.projects.at(-1)?.directory;
  return (latest && parentPath(latest)) || undefined;
}

/** Where the in-app Open folder dialog should start, and the error to show there. */
export interface InAppStart {
  directory: string;
  error: string;
}

/**
 * "Open folder": the operating system's own folder window in the desktop app when the selected
 * machine is this computer, like other desktop editors; the in-app browser everywhere else (a
 * remote machine, the browser build, the phone), since it asks the selected machine for folders.
 *
 * A folder picked in the system window is opened exactly as the in-app dialog opens one. If that
 * fails, the in-app dialog opens at the folder with the error, so its message and Retry show. A
 * system window that cannot be shown falls back to the in-app dialog without a word; closing it
 * without a folder does nothing.
 */
export async function openFolder({
  desktop,
  local,
  start,
  pick,
  openPicked,
  showInApp,
  isOpening = () => false,
}: {
  /** Running inside the desktop app's own window. */
  desktop: boolean;
  /** The selected machine is this computer. */
  local: boolean;
  /** Where the system window starts, if known. */
  start: string | undefined;
  /** Shows the system window; resolves with the folder, or null when closed without one. */
  pick: (start: string | undefined) => Promise<string | null>;
  /** Opens a folder as the in-app dialog's Open button does; rejects when that fails. */
  openPicked: (directory: string) => Promise<void>;
  /** Shows the in-app dialog, at a folder with an error when one is given. */
  showInApp: (at?: InAppStart) => void;
  /** Whether a folder is still being set up from an earlier pick; it is not set up twice. */
  isOpening?: (directory: string) => boolean;
}): Promise<void> {
  if (!desktop || !local) return showInApp();
  let directory: string | null;
  try {
    directory = await pick(start);
  } catch {
    return showInApp();
  }
  if (!directory || isOpening(directory)) return;
  try {
    await openPicked(directory);
  } catch (cause) {
    showInApp({
      directory,
      error:
        cause instanceof Error && cause.message ? cause.message : "Could not start project setup",
    });
  }
}

/** A folder's path as the double-open guard compares it: without a trailing separator. */
export function sameFolder(directory: string): string {
  return directory.replace(/(.)[\\/]+$/, "$1");
}

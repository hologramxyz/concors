import { open } from "@tauri-apps/plugin-dialog";

/**
 * Shows the operating system's own window for choosing one folder and resolves with the folder
 * chosen, or null when it was closed without one. Rejects when the window cannot be shown.
 */
export async function pickFolder(start: string | undefined): Promise<string | null> {
  const chosen = await open({
    title: "Open folder",
    directory: true,
    multiple: false,
    ...(start ? { defaultPath: start } : {}),
  });
  return typeof chosen === "string" ? chosen : null;
}

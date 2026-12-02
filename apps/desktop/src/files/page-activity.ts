import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import {
  FILE_PAGES_CAPABILITY,
  PAGE_EDIT_RENEW_MS,
  fileRole,
  isSecretPath,
  roleAtLeast,
  type AccessStateMessage,
  type FileActivityMessage,
  type FileOperation,
  type FileResult,
} from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/*
 * The app's side of pages (docs/pages.md): who is editing what, which chat wrote what, and this
 * person's own claim on the page they are editing. The machine decides; these only show it.
 */

const noActivity = () => () => undefined;

/** The connected machine's `file.activity`, kept current; null from older machines. */
export function useFileActivity(
  connection: DaemonConnection | null = null,
): FileActivityMessage | null {
  const context = useContext(TerminalConnectionContext);
  const source = connection ?? context;
  const subscribe = useCallback(
    (changed: () => void) =>
      source ? source.subscribeFileActivity(() => changed()) : noActivity(),
    [source],
  );
  return useSyncExternalStore(subscribe, () => source?.fileActivity ?? null);
}

/** Whether this person may edit a page here: the owner, or Steer on the file (never secrets). */
export function canEditPage(
  access: AccessStateMessage | null,
  projectId: string,
  path: string,
): boolean {
  if (!access || access.owner) return true;
  return !isSecretPath(path) && roleAtLeast(fileRole(access.grants, projectId, path), "steer");
}

type Request = (operation: FileOperation) => Promise<FileResult["outcome"]>;

/**
 * Holds this person's claim on a page while `wanted` (editing it, or holding a draft): taken at
 * once, renewed while it lasts, let go after. A refusal names who has it instead. Machines without
 * pages are left alone; their saves still check revisions.
 */
export function usePageClaim(options: {
  target: { projectId: string; epoch: string; path: string; directory?: string };
  request: Request;
  available: boolean;
  supported: boolean;
  wanted: boolean;
}): { refused: string | null } {
  const { request, available, supported, wanted } = options;
  const { projectId, epoch, path, directory } = options.target;
  const [refusal, setRefusal] = useState<{ key: string; message: string | null } | null>(null);
  const active = wanted && available && supported;
  // Remembered for the claim it answered, so a stale refusal never outlives it.
  const key = `${projectId}\0${directory ?? ""}\0${path}`;
  useEffect(() => {
    if (!active) return;
    let current = true;
    const setRefused = (message: string | null) => setRefusal({ key, message });
    const target = { projectId, epoch, path, ...(directory ? { directory } : {}) };
    const claim = () =>
      request({ kind: "editing", ...target, editing: true })
        .then((outcome) => {
          if (current) setRefused(outcome.status === "conflict" ? outcome.message : null);
        })
        .catch(() => undefined);
    void claim();
    const timer = setInterval(() => void claim(), PAGE_EDIT_RENEW_MS);
    return () => {
      current = false;
      clearInterval(timer);
      void request({ kind: "editing", ...target, editing: false }).catch(() => undefined);
    };
  }, [active, request, key, projectId, epoch, path, directory]);
  return { refused: active && refusal?.key === key ? refusal.message : null };
}

/** Whether the connected machine has pages (claims and `file.activity`). */
export function usePagesSupported(): boolean {
  const connection = useContext(TerminalConnectionContext);
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(FILE_PAGES_CAPABILITY)
  );
}

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  GIT_REVIEW_CAPABILITY,
  type GitOperation,
  type GitResult,
  type GitReviewFile,
  type GitReviewScope,
  type GitState,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { inReview } from "./commit-request";

const CHECK_EVERY_MS = 10_000;

export interface ReviewTarget {
  projectId: string;
  directory?: string | undefined;
  sessionId: string;
}

export type FileDiff =
  | { status: "loading" }
  | { status: "ready"; patch: string; binary: boolean; truncated: boolean }
  | { status: "error"; message: string };

export interface GitReview {
  /** "unsupported" is a daemon from before Git review; "offline" a machine that is away. */
  phase: "loading" | "ready" | "no-repository" | "unsupported" | "offline";
  state: GitState | null;
  files: GitReviewFile[];
  truncated: boolean;
  /** The chat has no turn to compare with yet. */
  noTurn: boolean;
  /** The last read failed; `files` are the last good ones. */
  error: string | null;
  diffs: Record<string, FileDiff>;
  refresh: () => void;
  loadDiff: (path: string) => void;
  /** Commit, push or create pull request; the state is read again after it. */
  run: (
    operation: DistributiveOmit<
      Extract<GitOperation, { kind: "commit" | "push" | "create-pull-request" }>,
      "epoch" | "projectId" | "directory"
    >,
  ) => Promise<GitResult["outcome"]>;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const signature = (files: readonly GitReviewFile[]) =>
  files.map((f) => `${f.change}:${f.path}:${f.additions}:${f.deletions}`).join("\n");

/**
 * A chat folder's Git state and its changes in one scope, read while the panel is open. Nothing on
 * the machine watches the folder, so it asks again every few seconds and when `generation` changes
 * (the agent finished a turn). A failed read keeps the last good list.
 */
export function useGitReview(
  target: ReviewTarget,
  scope: GitReviewScope,
  open: boolean,
  generation: unknown,
): GitReview {
  const connection = useContext(TerminalConnectionContext);
  const epoch = connection?.workspace?.epoch;
  const ready = connection?.state.status === "ready";
  const supported =
    ready && !!connection.state.daemon.capabilities?.includes(GIT_REVIEW_CAPABILITY);
  const key = JSON.stringify([epoch, target.projectId, target.directory, target.sessionId]);
  const [result, setResult] = useState<{
    key: string;
    scope: GitReviewScope;
    repository: boolean;
    state: GitState | null;
    files: GitReviewFile[];
    truncated: boolean;
    noTurn: boolean;
  } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [diffs, setDiffs] = useState<{ id: string; files: Record<string, FileDiff> }>({
    id: "",
    files: {},
  });
  const [asked, setAsked] = useState(0);
  const wanted = useRef(new Set<string>());
  const diffId = `${key}:${scope}`;

  const base = useCallback(
    () => ({
      epoch: epoch ?? "",
      projectId: target.projectId,
      ...(target.directory ? { directory: target.directory } : {}),
    }),
    [epoch, target.projectId, target.directory],
  );

  const readDiff = useCallback(
    async (path: string, quiet: boolean) => {
      if (!connection) return;
      const put = (diff: FileDiff) =>
        setDiffs((current) =>
          current.id === diffId
            ? { id: diffId, files: { ...current.files, [path]: diff } }
            : { id: diffId, files: { [path]: diff } },
        );
      if (!quiet) put({ status: "loading" });
      try {
        const { outcome } = await connection.requestGit(
          { kind: "diff", ...base(), scope, sessionId: target.sessionId, path },
          crypto.randomUUID(),
        );
        if (outcome.status === "diff")
          put({
            status: "ready",
            patch: outcome.patch,
            binary: outcome.binary,
            truncated: outcome.truncated,
          });
        else
          put({
            status: "error",
            message: "message" in outcome ? outcome.message : "Couldn't read this file",
          });
      } catch (cause) {
        put({
          status: "error",
          message: cause instanceof Error ? cause.message : "Couldn't read this file",
        });
      }
    },
    [connection, base, scope, target.sessionId, diffId],
  );

  useEffect(() => {
    if (!open || !supported || !connection || !epoch) return;
    let stopped = false;
    let asking = false;
    let last: string | null = null;
    // A fresh start (a refresh, a turn ending) reads the open files again: an edit that keeps a
    // file's line counts changes its patch without changing the list.
    const check = async () => {
      if (asking || document.hidden) return;
      asking = true;
      try {
        const [status, changes] = await Promise.all([
          connection.requestGit(
            { kind: "status", ...base(), sessionId: target.sessionId },
            crypto.randomUUID(),
          ),
          connection.requestGit(
            { kind: "changes", ...base(), scope, sessionId: target.sessionId },
            crypto.randomUUID(),
          ),
        ]);
        if (stopped) return;
        const failed = [status.outcome, changes.outcome].find(
          (outcome) => outcome.status === "error" || outcome.status === "signed-out",
        );
        if (failed && "message" in failed) throw new Error(failed.message);
        const repository =
          status.outcome.status !== "no-repository" && changes.outcome.status !== "no-repository";
        const files = changes.outcome.status === "changes" ? changes.outcome.files : [];
        setResult({
          key,
          scope,
          repository,
          state: status.outcome.status === "status" ? status.outcome.state : null,
          files,
          truncated: changes.outcome.status === "changes" && changes.outcome.truncated,
          noTurn: changes.outcome.status === "no-turn",
        });
        setError(null);
        // Open files are read again only when the list says something moved.
        const now = signature(files);
        if (last === null || last !== now)
          for (const path of wanted.current)
            if (files.some((file) => file.path === path)) void readDiff(path, true);
        last = now;
      } catch (cause) {
        if (!stopped)
          setError({
            key,
            message: cause instanceof Error ? cause.message : "Couldn't read changes",
          });
      } finally {
        asking = false;
      }
    };
    const run = () => void check();
    run();
    const timer = setInterval(run, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", run);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [
    open,
    supported,
    connection,
    epoch,
    key,
    scope,
    base,
    target.sessionId,
    generation,
    asked,
    readDiff,
  ]);

  const current = result?.key === key && result.scope === scope ? result : null;
  // Another scope's list is not this one's: the skeleton shows instead. The Git state is the same.
  const known = result?.key === key ? result : null;
  return {
    phase: !ready
      ? "offline"
      : !supported
        ? "unsupported"
        : known && !known.repository
          ? "no-repository"
          : current
            ? "ready"
            : "loading",
    state: known?.state ?? null,
    files: current?.files ?? [],
    truncated: current?.truncated ?? false,
    noTurn: current?.noTurn ?? false,
    error: error?.key === key ? error.message : null,
    diffs: diffs.id === diffId ? diffs.files : {},
    refresh: useCallback(() => setAsked((count) => count + 1), []),
    loadDiff: useCallback(
      (path) => {
        wanted.current.add(path);
        void readDiff(path, false);
      },
      [readDiff],
    ),
    run: useCallback(
      async (operation) => {
        if (!connection) throw new Error("Machine is disconnected");
        const { outcome } = await connection.requestGit(
          {
            ...inReview(operation, { scope, sessionId: target.sessionId }),
            ...base(),
          } as GitOperation,
          crypto.randomUUID(),
        );
        setAsked((count) => count + 1);
        return outcome;
      },
      [connection, base, scope, target.sessionId],
    ),
  };
}

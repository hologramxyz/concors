import { z } from "zod";
import { PersonSchema } from "./access.ts";

/*
 * Pages, and what made each artifact (docs/pages.md, docs/artifacts.md).
 *
 * A Markdown file shows as a page and a CSV file as a table, both edited in place and saved back
 * to the file. While someone edits one, everyone else sees "<name> is editing" and the machine
 * refuses anyone else's save of it, so two people never overwrite each other. An agent writing
 * the file meanwhile is not stopped (its tools write to disk directly); the person editing is
 * shown the change and chooses what to keep.
 *
 * The machine also remembers which chat last wrote each file through its own edit tools, so an
 * artifact can say "From <chat>" and a chat can show what it made.
 */

/** The daemon takes `editing` file requests and sends `file.activity`. */
export const FILE_PAGES_CAPABILITY = "file-pages-v1";

/** An edit claim lasts this long unless renewed; the app renews it while the editor is open. */
export const PAGE_EDIT_LEASE_MS = 45_000;
export const PAGE_EDIT_RENEW_MS = 15_000;
/** At most this many files are remembered with the chat that wrote them, oldest dropped first. */
export const MAX_ARTIFACT_ORIGINS = 1000;
/** And at most this many are sent to a client, newest first. */
export const MAX_SENT_ARTIFACT_ORIGINS = 300;

const Path = z.string().min(1).max(4096);

/** Someone editing a page: who, and since when. */
export const PageEditorSchema = z.object({
  projectId: z.string().uuid(),
  /** Another of the workspace's folders; absent for its own folder. */
  directory: z.string().min(1).max(4096).optional(),
  path: Path,
  person: PersonSchema,
  since: z.string().datetime(),
});
export type PageEditor = z.infer<typeof PageEditorSchema>;

/** The chat whose edit tools last wrote a file in a workspace (path from the workspace folder). */
export const ArtifactOriginSchema = z.object({
  projectId: z.string().uuid(),
  path: Path,
  sessionId: z.string().uuid(),
  at: z.string().datetime(),
});
export type ArtifactOrigin = z.infer<typeof ArtifactOriginSchema>;

/**
 * Sent after `workspace.subscribe` and whenever either list changes, narrowed to what the
 * recipient may see: editors of files they can read, origins of files they can read from chats
 * they can see.
 */
export const FileActivityMessageSchema = z.object({
  type: z.literal("file.activity"),
  editing: z.array(PageEditorSchema).max(200),
  origins: z.array(ArtifactOriginSchema).max(MAX_SENT_ARTIFACT_ORIGINS),
});
export type FileActivityMessage = z.infer<typeof FileActivityMessageSchema>;

/** Markdown pages. */
export function isMarkdownPage(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}
/** CSV tables. */
export function isTablePage(path: string): boolean {
  return /\.csv$/i.test(path);
}

/** Who is editing a file now, if anyone. */
export function pageEditor(
  editing: readonly PageEditor[],
  projectId: string,
  path: string,
  directory?: string,
): PageEditor | undefined {
  const normalized = path.replace(/^(\.\/)+/, "");
  return editing.find(
    (editor) =>
      editor.projectId === projectId &&
      editor.directory === directory &&
      editor.path.replace(/^(\.\/)+/, "") === normalized,
  );
}

/** The chat that last wrote a file, if the machine knows it. */
export function artifactOrigin(
  origins: readonly ArtifactOrigin[],
  projectId: string,
  path: string,
): ArtifactOrigin | undefined {
  const normalized = path.replace(/^(\.\/)+/, "");
  return origins.find(
    (origin) =>
      origin.projectId === projectId && origin.path.replace(/^(\.\/)+/, "") === normalized,
  );
}

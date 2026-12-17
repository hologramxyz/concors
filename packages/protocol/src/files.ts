import { z } from "zod";

/** The largest text file the editor opens and saves. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
/**
 * The limit before `LARGE_FILES_CAPABILITY`. A client that does not say it takes larger files
 * still gets this one: its own schema would refuse a larger file, and it would read as an error.
 */
export const LEGACY_FILE_BYTES = 1024 * 1024;
/**
 * Text files up to `MAX_FILE_BYTES` for a read that asks (`large`), and a read naming the
 * revision it has (`known`) answers `unchanged` instead of sending the same file again: a tab
 * checks its file every few seconds, and resending megabytes each time is slow on a remote link.
 */
export const LARGE_FILES_CAPABILITY = "project-files-large";
export const MAX_DIRECTORY_ENTRIES = 2000;
export const PROJECT_ICON_CAPABILITY = "project-icons";
export const MAX_PROJECT_ICON_BYTES = 256 * 1024;
/** PDFs and images open read-only in a file tab, sent whole as base64. */
export const FILE_PREVIEW_CAPABILITY = "file-previews";
export const MAX_PREVIEW_BYTES = 20 * 1024 * 1024;
/** Any regular file, sent whole as base64 so a link to it can be saved to the person's device. */
export const FILE_DOWNLOAD_CAPABILITY = "file-downloads";
export const MAX_DOWNLOAD_BYTES = MAX_PREVIEW_BYTES;
/**
 * Larger files, such as videos, read in pieces: one request per piece keeps every frame small and
 * each request well inside its timeout on a slow link. A piece states the file's size and modified
 * time, and a later piece of a file that has changed since is refused instead of mixing versions.
 */
export const FILE_RANGE_DOWNLOAD_CAPABILITY = "file-range-downloads";
export const MAX_RANGE_DOWNLOAD_BYTES = 1024 * 1024 * 1024;
export const DOWNLOAD_RANGE_BYTES = 512 * 1024;
/** Where a path from an agent's message really is, when it is not where the path says. */
export const FILE_LOCATE_CAPABILITY = "file-locate";
export const MAX_LOCATED_FILES = 5;
/** Finds files anywhere below a folder by name or path, without listing every folder first. */
export const FILE_SEARCH_CAPABILITY = "project-file-search";
export const MAX_FOUND_FILES = 60;
/** What git says changed since the last commit, for a project that is, or holds, repositories. */
export const FILE_CHANGES_CAPABILITY = "project-file-changes";
export const MAX_CHANGED_FILES = 2000;
/**
 * Rename, move, copy, delete (with restore), copying in an uploaded file, and creating a file
 * together with the folders on its way.
 */
export const FILE_MANAGE_CAPABILITY = "project-file-manage";
export const PREVIEW_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;
export const ProjectIconSchema = z.object({
  isGit: z.boolean(),
  source: z
    .string()
    .max(Math.ceil(MAX_PROJECT_ICON_BYTES / 3) * 4 + 64)
    .regex(/^data:image\/(?:png|svg\+xml|x-icon|webp);base64,[A-Za-z0-9+/]+=*$/)
    .nullable(),
});
export type ProjectIcon = z.infer<typeof ProjectIconSchema>;
const Path = z.string().max(4096);
const Target = {
  directory: z.string().min(1).max(4096).optional(),
  projectId: z.string().uuid(),
  epoch: z.string().uuid(),
  path: Path,
};
export const FileRequestSchema = z.object({
  type: z.literal("file.request"),
  requestId: z.string().uuid(),
  operation: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("project-icon"), ...Target, path: z.literal("") }),
    z.object({ kind: z.literal("list"), ...Target }),
    z.object({
      kind: z.literal("read"),
      ...Target,
      /** Takes files up to `MAX_FILE_BYTES`; without it, `LEGACY_FILE_BYTES`. */
      large: z.boolean().optional(),
      /** The revision the client has; the same file answers `unchanged`. */
      known: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    }),
    z.object({ kind: z.literal("preview"), ...Target }),
    z.object({ kind: z.literal("download"), ...Target }),
    z.object({ kind: z.literal("locate"), ...Target, path: Path.min(1) }),
    z.object({
      kind: z.literal("download-range"),
      ...Target,
      offset: z.number().int().nonnegative().max(MAX_RANGE_DOWNLOAD_BYTES),
      length: z.number().int().positive().max(DOWNLOAD_RANGE_BYTES),
      /** The file as the first piece found it; absent on the first piece. */
      expected: z
        .object({ size: z.number().int().nonnegative(), modified: z.number().nonnegative() })
        .optional(),
    }),
    z.object({
      kind: z.literal("create"),
      ...Target,
      path: Path.min(1),
      entryKind: z.enum(["file", "directory"]),
      /** Also creates the folders on the way; without it they must exist. */
      parents: z.boolean().optional(),
    }),
    /** `path` is the folder to search, empty for the whole project. */
    z.object({
      kind: z.literal("search"),
      ...Target,
      query: z.string().min(1).max(256),
      hidden: z.boolean().optional(),
    }),
    z.object({ kind: z.literal("changes"), ...Target, path: z.literal("") }),
    /** Also renames. Never replaces what is at `to`. */
    z.object({ kind: z.literal("move"), ...Target, path: Path.min(1), to: Path.min(1) }),
    z.object({ kind: z.literal("copy"), ...Target, path: Path.min(1), to: Path.min(1) }),
    /** Moves the entry to the machine's trash; `deleted` names it there, for `restore`. */
    z.object({ kind: z.literal("delete"), ...Target, path: Path.min(1) }),
    z.object({
      kind: z.literal("restore"),
      ...Target,
      path: z.literal(""),
      trashId: z.string().uuid(),
    }),
    /** Puts a finished upload at `path`, creating its folders. */
    z.object({
      kind: z.literal("import"),
      ...Target,
      path: Path.min(1),
      uploadId: z.string().uuid(),
      /** Sends a file already there to the trash instead of refusing. */
      replace: z.boolean().optional(),
    }),
    z.object({
      kind: z.literal("write"),
      ...Target,
      content: z.string().max(MAX_FILE_BYTES),
      expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ]),
});
export type FileRequest = z.infer<typeof FileRequestSchema>;
export type FileOperation = FileRequest["operation"];
export const ProjectFileSchema = z.object({
  path: Path,
  content: z.string().max(MAX_FILE_BYTES),
  revision: z.string(),
  size: z.number().int().nonnegative(),
});
export type ProjectFile = z.infer<typeof ProjectFileSchema>;
export const FilePreviewSchema = z.object({
  path: Path,
  mime: z.enum(PREVIEW_MIME_TYPES),
  data: z
    .string()
    .max(Math.ceil(MAX_PREVIEW_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]*=*$/),
  size: z.number().int().nonnegative(),
});
export type FilePreview = z.infer<typeof FilePreviewSchema>;
export const FileDownloadSchema = z.object({
  path: Path,
  data: z
    .string()
    .max(Math.ceil(MAX_DOWNLOAD_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]*=*$/),
  size: z.number().int().nonnegative(),
});
export type FileDownload = z.infer<typeof FileDownloadSchema>;
export const FileRangeSchema = z.object({
  path: Path,
  offset: z.number().int().nonnegative(),
  data: z
    .string()
    .max(Math.ceil(DOWNLOAD_RANGE_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]*=*$/),
  /** The whole file's size and modified time, for the pieces still to come. */
  size: z.number().int().nonnegative().max(MAX_RANGE_DOWNLOAD_BYTES),
  modified: z.number().nonnegative(),
});
export type FileRange = z.infer<typeof FileRangeSchema>;
export const FileEntrySchema = z.object({
  name: z.string(),
  path: Path,
  kind: z.enum(["directory", "file", "symlink", "other"]),
});
export type FileEntry = z.infer<typeof FileEntrySchema>;
export const FoundFileSchema = z.object({
  path: Path,
  /** Which characters of `path` matched, to show why it is listed. */
  positions: z.array(z.number().int().nonnegative()).max(256),
});
export type FoundFile = z.infer<typeof FoundFileSchema>;
export const FileChangeSchema = z.object({
  path: Path,
  change: z.enum(["added", "modified", "deleted", "conflicted"]),
});
export type FileChange = z.infer<typeof FileChangeSchema>;
export const FileResultSchema = z.object({
  type: z.literal("file.result"),
  requestId: z.string().uuid(),
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("project-icon"), icon: ProjectIconSchema }),
    z.object({
      status: z.literal("listed"),
      entries: z.array(FileEntrySchema).max(MAX_DIRECTORY_ENTRIES),
      truncated: z.boolean(),
    }),
    z.object({ status: z.literal("read"), file: ProjectFileSchema }),
    /** The file is still at the revision the read named. */
    z.object({ status: z.literal("unchanged") }),
    z.object({ status: z.literal("preview"), preview: FilePreviewSchema }),
    z.object({ status: z.literal("downloaded"), download: FileDownloadSchema }),
    z.object({ status: z.literal("range"), range: FileRangeSchema }),
    z.object({
      status: z.literal("located"),
      /** Best first; empty when nothing matches. */
      paths: z.array(Path).max(MAX_LOCATED_FILES),
    }),
    z.object({ status: z.literal("written"), file: ProjectFileSchema }),
    z.object({ status: z.literal("created"), entry: FileEntrySchema }),
    z.object({
      status: z.literal("found"),
      /** Best first. */
      files: z.array(FoundFileSchema).max(MAX_FOUND_FILES),
      /** Every file that matched, including those past the limit. */
      total: z.number().int().nonnegative(),
      /** Matches left out because they are hidden. */
      hidden: z.number().int().nonnegative(),
      /** The project was too large to search in full. */
      partial: z.boolean(),
    }),
    z.object({
      status: z.literal("changes"),
      /** False where there is no repository to compare with. */
      repository: z.boolean(),
      /** Latest edit first. */
      changes: z.array(FileChangeSchema).max(MAX_CHANGED_FILES),
      truncated: z.boolean(),
    }),
    z.object({ status: z.literal("moved"), entry: FileEntrySchema }),
    z.object({ status: z.literal("deleted"), trashId: z.string().uuid() }),
    /** An import found something of that name; nothing was written. */
    z.object({ status: z.literal("exists"), path: Path }),
    z.object({ status: z.literal("conflict"), message: z.string() }),
    z.object({ status: z.literal("error"), message: z.string() }),
  ]),
});
export type FileResult = z.infer<typeof FileResultSchema>;

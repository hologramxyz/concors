import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { artifactOrigin, isMarkdownPage, isTablePage, pageEditor } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { isMe, personName, useTeamAccess } from "@/team/access";
import { canEditPage, useFileActivity, usePageClaim, usePagesSupported } from "./page-activity";
import { CsvTablePage, MarkdownPage } from "./page-view";
import { PinFileButton } from "./pin-file-button";
import { RefreshCw, Save, WrapText, Search, Ellipsis, Copy, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { CopyButton } from "@/agents/markdown";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { useFiles, type OpenFile } from "./context";
import { FileTypeIcon } from "./file-type-icon";
import { loadCodeEditor } from "./editor-loader";
import { useFilePrompts } from "./prompts";
import { CompactLayoutContext } from "@/components/compact-layout";
import { MediaFileTab } from "./media-tab";
import { previewKind } from "./preview-kind";
import { VideoFileTab } from "./video-tab";
import { useFileRequest } from "./use-file-request";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
const CodeEditor = lazy(loadCodeEditor);

export function FileTabLabel({ file }: { file: OpenFile }) {
  const state = useSyncExternalStore(file.document.subscribe, file.document.getSnapshot);
  const files = useFiles();
  const dirty = state.base !== null && state.content !== state.base.content;
  return (
    <div
      data-active-tab={files.active[file.scope] === file.id ? "" : undefined}
      className={`group flex shrink-0 items-center rounded-md border ${files.active[file.scope] === file.id ? "border-border bg-background shadow-xs" : "border-transparent"}`}
    >
      <SidebarTooltip place="title-bar" content={`${file.directory}/${file.path}`}>
        <button
          type="button"
          aria-pressed={files.active[file.scope] === file.id}
          onClick={() => files.select(file.scope, file.id)}
          className="flex max-w-52 items-center gap-1.5 px-2 py-1 text-ui"
        >
          <FileTypeIcon path={file.path} className="size-[18px]" />
          <span className="truncate">{file.path.split("/").pop()}</span>
          {dirty && <span aria-label="Unsaved changes">●</span>}
        </button>
      </SidebarTooltip>
      <SidebarTooltip place="title-bar" content="Close file">
        <button
          type="button"
          disabled={state.busy}
          aria-label={`Close ${file.path} file`}
          onClick={() => files.close(file)}
          className="flex items-center justify-center px-1.5 text-muted-foreground hover:text-foreground disabled:opacity-40"
        >
          <X className="size-3.5" />
        </button>
      </SidebarTooltip>
    </div>
  );
}
export function FileTab({ file }: { file: OpenFile }) {
  const kind = previewKind(file.path);
  if (kind === "video") return <VideoFileTab file={file} />;
  return kind ? <MediaFileTab file={file} kind={kind} /> : <TextFileTab file={file} />;
}
function TextFileTab({ file }: { file: OpenFile }) {
  const prompts = useFilePrompts();
  const compact = useContext(CompactLayoutContext);
  const state = useSyncExternalStore(file.document.subscribe, file.document.getSnapshot);
  // Markdown and CSV files are pages: shown rendered (a table for CSV), edited in place, and
  // followed live while an agent writes them (docs/pages.md).
  const markdown = isMarkdownPage(file.path);
  const table = isTablePage(file.path);
  const page = markdown || table;
  const [mode, setMode] = useState({
    preview: page && !file.location.line,
    navigation: file.navigation,
    readOnlySource: false,
  });
  const preview = file.location.line && mode.navigation !== file.navigation ? false : mode.preview;
  const readOnlySource = !preview && mode.readOnlySource;
  const [compare, setCompare] = useState(false);
  const [searchRequest, setSearchRequest] = useState(0);
  const [wrap, setWrap] = useState(compact);
  const [vimEnabled, setVim] = useState(() => {
    try {
      return localStorage.getItem("concors.files.vim") === "true";
    } catch {
      return false;
    }
  });
  const { available, request } = useFileRequest(file);
  const activity = useFileActivity();
  const access = useTeamAccess();
  const agents = useAgents();
  const target = file.document.target;
  const origin =
    activity && page ? artifactOrigin(activity.origins, file.projectId, file.path) : undefined;
  const originAt = target.directory ? undefined : origin?.at;
  // A page follows the disk: soon after an agent's edit tool writes it, and every moment or so
  // for anything else that writes it (a command, another editor).
  const check = useCallback(
    () => file.document.check(request, { follow: page }),
    [file.document, request, page],
  );
  useEffect(() => {
    if (!available) return;
    if (!file.document.getSnapshot().base) void file.document.load(request);
    else void check();
    let checking = false;
    const poll = () => {
      if (document.hidden || checking) return;
      checking = true;
      void check().finally(() => {
        checking = false;
      });
    };
    const timer = setInterval(poll, page ? 1500 : 5000);
    window.addEventListener("focus", poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, [file.document, available, request, check, page, originAt]);
  const dirty = state.base !== null && state.content !== state.base.content;
  const save = () => {
    if (available) void file.document.save(request);
  };
  const editor =
    activity && page
      ? pageEditor(activity.editing, file.projectId, file.path, target.directory)
      : undefined;
  const othersEditing = editor && !isMe(editor.person, access) ? editor : undefined;
  const mayEdit = !page || canEditPage(access, file.projectId, file.path);
  const [cellOpen, setCellOpen] = useState(false);
  const pagesSupported = usePagesSupported();
  const claim = usePageClaim({
    target,
    request,
    available,
    supported: pagesSupported,
    wanted:
      page && mayEdit && (dirty || cellOpen || (markdown && !mode.preview && !readOnlySource)),
  });
  const blockedBy = othersEditing
    ? `${personName(othersEditing.person, access)} is editing this page.`
    : claim.refused;
  const pageLocked = page && (!mayEdit || !!blockedBy || readOnlySource);
  const editablePage = page && !pageLocked && available;
  // Who changed the page while this person had a draft: the chat, when its tool wrote it.
  const changedBy =
    origin && state.changed ? agents.find((agent) => agent.id === origin.sessionId)?.name : null;
  return (
    <section
      aria-label={`File ${file.path}`}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-t"
    >
      <div
        data-file-toolbar
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-2"
      >
        <span
          data-file-path
          title={`${file.directory}/${file.path}`}
          className="min-w-20 flex-1 truncate font-mono text-ui text-muted-foreground"
        >
          {file.path}
        </span>
        <PinFileButton file={file} />
        {page && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              // Done saves the page's draft and shows the page again.
              if (!preview && markdown && dirty && available) void file.document.save(request);
              setMode({
                preview: !preview,
                navigation: file.navigation,
                readOnlySource: preview && pageLocked,
              });
            }}
          >
            {preview ? (pageLocked ? "View source" : "Edit source") : markdown ? "Done" : "Table"}
          </Button>
        )}
        {compact ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="mobile-icon ml-auto" aria-label="File options">
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                onSelect={() => {
                  setMode({
                    preview: false,
                    navigation: file.navigation,
                    readOnlySource: pageLocked,
                  });
                  setSearchRequest((value) => value + 1);
                }}
              >
                <Search />
                Find in file
              </DropdownMenuItem>
              <DropdownMenuCheckboxItem checked={wrap} onCheckedChange={setWrap}>
                Word wrap
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem checked={vimEnabled} onCheckedChange={setVim}>
                Vim keybindings
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  void copyText(state.content).catch(() =>
                    prompts.notify("Could not copy this file to the clipboard."),
                  );
                }}
              >
                <Copy />
                Copy file
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!available || state.busy}
                onSelect={() => {
                  void (async () => {
                    if (
                      !dirty ||
                      (await prompts.confirm("Discard your draft and reload this file from disk?"))
                    )
                      await file.document.load(request, true);
                  })();
                }}
              >
                <RefreshCw />
                Reload from disk
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={vimEnabled}
              onClick={() => {
                const next = !vimEnabled;
                setVim(next);
                try {
                  localStorage.setItem("concors.files.vim", String(next));
                } catch {
                  /* The toggle still works when browser storage is unavailable. */
                }
              }}
            >
              Vim
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Toggle word wrap"
              aria-pressed={wrap}
              onClick={() => setWrap(!wrap)}
            >
              <WrapText />
            </Button>
            <CopyButton text={state.content} label="Copy file" />
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Reload file from disk"
              disabled={!available || state.busy}
              onClick={async () => {
                if (
                  !dirty ||
                  (await prompts.confirm("Discard your draft and reload this file from disk?"))
                )
                  void file.document.load(request, true);
              }}
            >
              <RefreshCw />
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={!available || state.busy || !dirty || state.changed || pageLocked}
          onClick={save}
        >
          <Save />
          {state.busy ? "Working…" : "Save"}
        </Button>
      </div>
      {!available && (
        <p role="status" className="border-b px-3 py-2 text-ui text-muted-foreground">
          Disconnected. Your draft is kept; reconnect to save.
        </p>
      )}
      {page && (blockedBy || !mayEdit) && (
        <p
          role="status"
          data-page-editor={othersEditing?.person.id}
          className="border-b bg-muted/50 px-3 py-2 text-ui"
        >
          {blockedBy
            ? `${blockedBy} You can read it, and it updates as they save.`
            : `You can read this page. Ask ${access?.machineOwner?.name || "the owner"} for Steer to edit it.`}
        </p>
      )}
      {state.error && (
        <p role="alert" className="border-b px-3 py-2 text-ui text-destructive">
          {state.error}
        </p>
      )}
      {state.changed && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b bg-muted/50 px-3 py-2 text-ui"
        >
          <span className="flex-1">
            {changedBy
              ? `${changedBy} changed this page while you were editing. Your version is kept.`
              : "This file changed on the machine. Your version is kept."}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={!available || state.busy}
            onClick={() => {
              setCompare(!compare);
              if (!compare) void file.document.check(request);
            }}
          >
            {compare ? "Hide disk version" : "Compare with disk"}
          </Button>
        </div>
      )}
      {compare && state.disk && (
        <div className="flex max-h-[45%] min-h-0 flex-col border-b bg-muted/50">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-ui">
            <span className="flex-1">Latest version on disk</span>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                if (
                  !dirty ||
                  (await prompts.confirm("Discard your draft and use the disk version?"))
                ) {
                  void file.document.load(request, true);
                  setCompare(false);
                }
              }}
            >
              Use disk version
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={state.busy || !available}
              onClick={async () => {
                if (
                  await prompts.confirm(
                    "Use your draft in place of the disk version shown? You still need to Save.",
                  )
                ) {
                  file.document.keepDraftOnLatest();
                  setCompare(false);
                }
              }}
            >
              Keep my draft
            </Button>
          </div>
          <pre className="min-h-0 overflow-auto px-3 pb-3 font-mono text-ui">
            {state.disk.content}
          </pre>
        </div>
      )}
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {state.base ? (
          preview && table ? (
            <CsvTablePage
              path={file.path}
              content={state.content}
              onEditing={setCellOpen}
              onChange={
                editablePage
                  ? (content) => {
                      // A cell is saved as soon as it is changed, as a spreadsheet does.
                      file.document.edit(content);
                      void file.document.save(request);
                    }
                  : undefined
              }
            />
          ) : preview ? (
            <MarkdownPage
              path={file.path}
              content={state.content}
              onEdit={
                editablePage
                  ? () =>
                      setMode({
                        preview: false,
                        navigation: file.navigation,
                        readOnlySource: false,
                      })
                  : undefined
              }
            />
          ) : (
            <Suspense
              fallback={
                <pre
                  aria-label={`Source of ${file.path}`}
                  className="selectable h-full overflow-auto p-3 font-mono text-sm leading-relaxed"
                >
                  {state.content}
                </pre>
              }
            >
              <CodeEditor
                content={state.content}
                path={file.path}
                onChange={file.document.edit}
                onSave={save}
                readOnly={pageLocked}
                vimEnabled={vimEnabled}
                wrap={wrap}
                location={file.location}
                navigation={file.navigation}
                searchRequest={searchRequest}
                focusLocation={!compact}
              />
            </Suspense>
          )
        ) : (
          <p role="status" className="p-4 text-sm text-muted-foreground">
            {state.busy
              ? "Reading file…"
              : state.error
                ? "Choose another file or retry with Reload."
                : "Waiting for the machine…"}
          </p>
        )}
      </div>
      <div className="shrink-0 border-t px-3 py-1 font-mono text-xs text-muted-foreground">
        {dirty ? "Unsaved changes" : state.base ? "Saved on machine" : "File preview"}.{" "}
        {/* A phone saves with the Save button; it has no keyboard for these. */}
        {!compact && !pageLocked && (vimEnabled ? "Vim: :w to save" : "⌘/Ctrl+S to save")}
      </div>
    </section>
  );
}

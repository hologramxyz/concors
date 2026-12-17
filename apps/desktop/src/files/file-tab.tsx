import { lazy, Suspense, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { RefreshCw, Save, WrapText, Search, Ellipsis, Copy, X, Globe } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { AgentMarkdown, CopyButton } from "@/agents/markdown";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { modShortcut } from "@/lib/platform";
import { ShortcutKeys } from "@/shortcuts/shortcut-keys";
import { useFiles, type OpenFile } from "./context";
import { FileTypeIcon } from "./file-type-icon";
import { loadCodeEditor } from "./editor-loader";
import { useFilePrompts } from "./prompts";
import { CompactLayoutContext } from "@/components/compact-layout";
import { BinaryFileTab, ImagePreview } from "./binary-tab";
import { MediaFileTab } from "./media-tab";
import { PlaybackFileTab } from "./playback-tab";
import { previewKind, textPreviewKind } from "./preview-kind";
import { useFileRequest } from "./use-file-request";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { canOpenPages, openPage } from "@/tauri/open-page";
import { isHtmlPath, projectPage } from "./html-page";
const CodeEditor = lazy(loadCodeEditor);
const SpreadsheetView = lazy(() => import("./spreadsheet-view"));

export function FileTabLabel({ file }: { file: OpenFile }) {
  const state = useSyncExternalStore(file.document.subscribe, file.document.getSnapshot);
  const files = useFiles();
  const dirty = state.base !== null && state.content !== state.base.content;
  return (
    <div
      data-active-tab={files.active[file.scope] === file.id ? "" : undefined}
      className={`group flex h-(--ds-size-tab) shrink-0 items-center rounded-ds-sm ${files.active[file.scope] === file.id ? "ds-tab-selected" : "hover:bg-sidebar-row-hover"}`}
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
          <X className="size-ds-icon-xs" />
        </button>
      </SidebarTooltip>
    </div>
  );
}
export function FileTab({ file }: { file: OpenFile }) {
  const kind = previewKind(file.path);
  if (kind === "video" || kind === "audio") return <PlaybackFileTab file={file} kind={kind} />;
  if (kind === "pdf" || kind === "image") return <MediaFileTab file={file} kind={kind} />;
  return kind ? <BinaryFileTab file={file} kind={kind} /> : <TextFileTab file={file} />;
}
function TextFileTab({ file }: { file: OpenFile }) {
  const prompts = useFilePrompts();
  const compact = useContext(CompactLayoutContext);
  const state = useSyncExternalStore(file.document.subscribe, file.document.getSnapshot);
  const kind = textPreviewKind(file.path);
  const [mode, setMode] = useState({
    preview: kind !== null && !file.location.line,
    navigation: file.navigation,
  });
  const preview = file.location.line && mode.navigation !== file.navigation ? false : mode.preview;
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
  useEffect(() => {
    if (!available) return;
    if (!file.document.getSnapshot().base) void file.document.load(request);
    else void file.document.check(request);
    let checking = false;
    const check = () => {
      if (document.hidden || checking) return;
      checking = true;
      void file.document.check(request).finally(() => {
        checking = false;
      });
    };
    const timer = setInterval(check, 5000);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [file.document, available, request]);
  const dirty = state.base !== null && state.content !== state.base.content;
  // The editor refuses files past its limit; a page that big can still open in the browser.
  const tooLarge = !state.base && /editor (limit|opens)/.test(state.error ?? "");
  const connection = useContext(TerminalConnectionContext);
  const [opening, setOpening] = useState(false);
  // The page as it is in the editor, drafts included, with the files beside it from the machine.
  const openInBrowser = () => {
    if (!connection || !available) return;
    setOpening(true);
    const target = { ...file.document.target, directory: file.directory };
    openPage(
      file.path.split("/").pop() || "page.html",
      projectPage(connection, target, state.base ? state.content : undefined),
    )
      .catch((cause: unknown) =>
        prompts.notify(
          cause instanceof Error ? cause.message : "Could not open this page in your browser.",
        ),
      )
      .finally(() => setOpening(false));
  };
  const save = () => {
    if (available) void file.document.save(request);
  };
  const binary = /^(This is not a UTF-8 text file|Binary files cannot be edited)/.test(
    state.error ?? "",
  );
  // The daemon checks size before decoding, so large unclassified files never get a binary error.
  if (
    !state.base &&
    (binary || (tooLarge && (kind === "table" || (!kind && !isHtmlPath(file.path)))))
  )
    return <BinaryFileTab file={file} kind={kind === "table" ? "spreadsheet" : "binary"} />;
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
        {kind && state.base && (
          <Button
            size="md"
            variant="ghost"
            onClick={() => setMode({ preview: !preview, navigation: file.navigation })}
          >
            {preview ? "Edit source" : "Preview"}
          </Button>
        )}
        {isHtmlPath(file.path) && canOpenPages && (
          <Button
            size="md"
            variant="ghost"
            disabled={!available || opening}
            onClick={openInBrowser}
          >
            <Globe />
            {opening ? "Opening…" : "Open in browser"}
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
                  setMode({ preview: false, navigation: file.navigation });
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
              size="md"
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
              size="icon-sm"
              variant="ghost"
              aria-label="Toggle word wrap"
              aria-pressed={wrap}
              onClick={() => setWrap(!wrap)}
            >
              <WrapText />
            </Button>
            <CopyButton text={state.content} label="Copy file" />
            <Button
              size="icon-sm"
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
          size="md"
          variant="outline"
          disabled={!available || state.busy || !dirty || state.changed}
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
          <span className="flex-1">This file changed on the machine. Your version is kept.</span>
          <Button
            size="md"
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
              size="md"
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
              size="md"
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
          preview ? (
            kind === "table" ? (
              <Suspense
                fallback={
                  <p role="status" className="p-4 text-sm">
                    Opening spreadsheet…
                  </p>
                }
              >
                <SpreadsheetView data={state.content} path={file.path} />
              </Suspense>
            ) : kind === "svg" ? (
              <ImagePreview
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(state.content)}`}
                name={file.path.split("/").pop() ?? file.path}
              />
            ) : (
              <div data-file-preview className="h-full overflow-auto p-5">
                <AgentMarkdown sourcePath={file.path}>{state.content}</AgentMarkdown>
              </div>
            )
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
          <div role="status" className="space-y-3 p-4 text-sm text-muted-foreground">
            <p>
              {state.busy
                ? "Reading file…"
                : !state.error
                  ? "Waiting for the machine…"
                  : tooLarge && isHtmlPath(file.path) && canOpenPages
                    ? "You can still see the page in your browser."
                    : tooLarge
                      ? "Open it in a terminal instead."
                      : "Choose another file or retry with Reload."}
            </p>
            {!state.busy && tooLarge && isHtmlPath(file.path) && canOpenPages && (
              <Button
                size="md"
                variant="outline"
                disabled={!available || opening}
                onClick={openInBrowser}
              >
                <Globe />
                {opening ? "Opening…" : "Open in browser"}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t px-3 py-1 font-mono text-xs text-muted-foreground">
        {dirty ? "Unsaved changes" : state.base ? "Saved on machine" : "File preview"}.{" "}
        {/* A phone saves with the Save button; it has no keyboard for these. */}
        {!compact &&
          (vimEnabled ? (
            "Vim: :w to save"
          ) : (
            <>
              <ShortcutKeys text={modShortcut("S")} plain /> to save
            </>
          ))}
      </div>
    </section>
  );
}

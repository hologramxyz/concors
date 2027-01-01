import { useContext } from "react";
import { FileLinkContext, FileLinkTargetContext } from "@/files/context";
import {
  Children,
  createContext,
  isValidElement,
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type ComponentProps,
  type ReactNode,
} from "react";
import Markdown, { defaultUrlTransform, type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, GitPullRequest, ImageOff, WrapText } from "lucide-react";
import {
  MAX_ATTACHMENT_READ_BYTES,
  MAX_MESSAGE_IMAGES,
  namedFileSource,
  type AgentItem,
  type UnkeptReason,
} from "@concors/protocol";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { downloadProjectFile } from "@/files/download";
import { fileTargetMissing, locateFileTarget } from "@/files/locate";
import { isHtmlPath, projectPage } from "@/files/html-page";
import { canOpenPages, openPage } from "@/tauri/open-page";
import { copyText } from "@/lib/clipboard";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { openExternal, openPreview } from "@/tauri/open-external";
import { canSaveFiles, saveFile } from "@/tauri";
import { LinkMenu } from "./link-menu";
import { isFileLink, localPreviewLink, previewLinkUrl } from "./preview-links";
import { remarkFileMentions } from "./file-mentions";
import { remarkHideBrowserComplete, remarkHideIncompleteLink } from "./browser-complete-markers";
import { AttachmentPreview, InlineImage } from "./attachment-preview";
import { InlineAttachment } from "./inline-media";
import { messageImageIndex } from "./message-images";
import { QUOTE_COPY_SOURCE, quotedSource } from "./markdown-quote";
import { linkedSession } from "./linked-session";
import { pullRequestLink } from "./pull-request-link";
import { SessionLink } from "./session-link";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
const HighlightedCode = lazy(() => import("./highlighted-code"));

export function CopyButton({ text, label = "Copy message" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState(false);
  return (
    <SidebarTooltip
      place="above"
      content={copied ? "Copied" : error ? "Copy failed; try again" : label}
    >
      <button
        type="button"
        aria-label={copied ? "Copied" : error ? "Copy failed; try again" : label}
        className="mobile-copy-button inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={() => {
          void copyText(text).then(
            () => {
              setCopied(true);
              setError(false);
            },
            () => {
              setCopied(false);
              setError(true);
            },
          );
        }}
        onBlur={() => setCopied(false)}
      >
        {copied ? <Check className="size-ds-icon-xs" /> : <Copy className="size-ds-icon-xs" />}
      </button>
    </SidebarTooltip>
  );
}
function codeText(value: ReactNode): string {
  return Children.toArray(value)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child)
        ? codeText(child.props.children)
        : typeof child === "string" || typeof child === "number"
          ? String(child)
          : "",
    )
    .join("");
}
const languageLabels = new Map(
  Object.entries({
    ts: "TypeScript",
    typescript: "TypeScript",
    tsx: "TSX",
    js: "JavaScript",
    javascript: "JavaScript",
    jsx: "JSX",
    py: "Python",
    python: "Python",
    rs: "Rust",
    rust: "Rust",
    go: "Go",
    golang: "Go",
    sh: "Shell",
    shell: "Shell",
    bash: "Bash",
    zsh: "Zsh",
    json: "JSON",
    md: "Markdown",
    markdown: "Markdown",
    css: "CSS",
    html: "HTML",
    yaml: "YAML",
    yml: "YAML",
    sql: "SQL",
    xml: "XML",
    cpp: "C++",
    csharp: "C#",
    diff: "Diff",
    patch: "Diff",
  }),
);

function DiffCode({ code }: { code: string }) {
  const lines = code.split("\n");
  return (
    <code>
      {lines.map((line, index) => {
        const meta = /^(?:\+\+\+|---)\s/.test(line);
        const tint = meta
          ? undefined
          : line.startsWith("+")
            ? "bg-status-success-bg text-fg-primary"
            : line.startsWith("-")
              ? "bg-status-danger-bg text-fg-primary"
              : undefined;
        return (
          <span key={index} className={tint}>
            {line}
            {index < lines.length - 1 ? "\n" : ""}
          </span>
        );
      })}
    </code>
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  const language = isValidElement<{ className?: string }>(child)
    ? child.props.className?.replace("language-", "")
    : undefined;
  const label = language ? (languageLabels.get(language.toLowerCase()) ?? language) : "Code";
  const code = codeText(children).replace(/\n$/, "");
  const [wrap, setWrap] = useState(false);
  return (
    <div data-panel className="my-ds-4 overflow-clip rounded-ds-md bg-surface-raised">
      <div
        data-code-header
        className="flex items-center gap-1 py-1 pr-2 pl-3 text-xs text-muted-foreground"
      >
        <span className="mr-auto min-w-0 truncate">{label}</span>
        <SidebarTooltip place="above" content={wrap ? "Scroll long lines" : "Wrap long lines"}>
          <button
            type="button"
            aria-label="Wrap long lines"
            aria-pressed={wrap}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
            onClick={() => setWrap((value) => !value)}
          >
            <WrapText className="size-ds-icon-xs" />
          </button>
        </SidebarTooltip>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre
        data-wrap={wrap || undefined}
        className="chat-scroll m-0! rounded-none! bg-transparent! pt-1!"
      >
        {label === "Diff" ? (
          <DiffCode code={code} />
        ) : (
          <Suspense fallback={children}>
            <HighlightedCode code={code} language={language ?? null} />
          </Suspense>
        )}
      </pre>
    </div>
  );
}
/** What the Markdown components need from the message they render, without being rebuilt. */
const MarkdownScope = createContext<{
  item?: AgentItem | undefined;
  sourcePath?: string | undefined;
  source?: string | undefined;
}>({});
/** A quote inside a quote is copied with the one around it. */
const InsideQuote = createContext(false);

/** Agents quote what is meant to be pasted elsewhere, such as a prompt, so it copies like code. */
function MarkdownQuote({ children, node }: ComponentProps<"blockquote"> & ExtraProps) {
  const { source } = useContext(MarkdownScope);
  const nested = useContext(InsideQuote);
  const start = node?.position?.start.offset,
    end = node?.position?.end.offset;
  if (nested) return <blockquote>{children}</blockquote>;
  const filtered = node?.properties[QUOTE_COPY_SOURCE];
  const copy =
    typeof filtered === "string"
      ? filtered
      : source !== undefined && start !== undefined && end !== undefined
        ? quotedSource(source, start, end)
        : undefined;
  return (
    <div className="chat-quote">
      <InsideQuote value>
        <blockquote>{children}</blockquote>
      </InsideQuote>
      {copy !== undefined && <CopyButton text={copy} label="Copy quote" />}
    </div>
  );
}

function MarkdownImage({ src, alt }: ComponentProps<"img">) {
  const { item } = useContext(MarkdownScope);
  const source = typeof src === "string" ? src : "";
  const index = item ? messageImageIndex(item.attachments, source) : -1;
  if (item && index >= 0) return <InlineImage item={item} index={index} alt={alt ?? ""} />;
  // Web images are never loaded; a file the daemon could not keep says so.
  if (item?.status === "running") return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-sm text-muted-foreground"
      title={source ? `Image not available: ${source}` : undefined}
    >
      <ImageOff className="size-ds-icon-xs shrink-0" aria-hidden="true" />
      {alt || source || "Image"}
    </span>
  );
}

function MarkdownLink({ children: content, href, node: _node, ...props }: LinkProps) {
  const openFile = useContext(FileLinkContext);
  const fileTarget = useContext(FileLinkTargetContext);
  const connection = useContext(TerminalConnectionContext);
  const { item, sourcePath } = useContext(MarkdownScope);
  const [gone, setGone] = useState(false);
  // Asked for from the link's menu while the file is still there; the link returns afterwards.
  const [copyOpen, setCopyOpen] = useState(false);
  const [note, setNote] = useState(false);
  // Closing the copy puts the link back as a new element, so focus is returned to it by hand.
  const link = useRef<HTMLAnchorElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (copyOpen || !refocus.current) return;
    refocus.current = false;
    // After the dialog has finished handing focus back to where it came from.
    const frame = requestAnimationFrame(() => link.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [copyOpen]);
  const preview = href && connection ? localPreviewLink(href) : null;
  const previewUrl =
    preview && connection?.endpoint.kind === "remote"
      ? connection.previewUrl(preview.preview)
      : null;
  const session = href ? linkedSession(href) : null;
  if (session)
    return (
      <SessionLink id={session} fallback={content}>
        {content}
      </SessionLink>
    );
  if (href?.startsWith("attachment:")) {
    const index = item?.attachments?.findIndex(({ source }) => source === href) ?? -1;
    const attachment = item?.attachments?.[index];
    if (item?.kind === "assistant" && attachment)
      return <InlineAttachment item={item} attachment={attachment} index={index} label={content} />;
    // Still being written: the space its media will take, so the reply does not jump when the
    // file is saved. A finished reply without the file says so beside the link's words.
    return item?.status === "running" ? (
      <span
        data-inline-media="saving"
        role="status"
        title="Saving attachment…"
        className="my-2 flex h-40 w-full max-w-md animate-pulse items-end rounded-lg border bg-muted/60 p-ds-3 text-sm text-muted-foreground motion-reduce:animate-none"
      >
        {content}
      </span>
    ) : (
      <span title="Attachment unavailable">
        {content}
        <span className="ml-ds-2 text-sm text-muted-foreground">Attachment unavailable</span>
      </span>
    );
  }
  // The preview address carries access in its fragment, so it is only used on click and never
  // lands in the DOM. A preview that stopped listening simply does not open.
  if (href && previewUrl && preview) {
    const openLink = () =>
      void openPreview(preview.preview, previewLinkUrl(preview, previewUrl)).catch(() => undefined);
    return (
      <LinkMenu open={openLink} openLabel="Open preview" copy={href} copyLabel="Copy link">
        <a
          {...props}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => {
            event.preventDefault();
            openLink();
          }}
        >
          {content}
        </a>
      </LinkMenu>
    );
  }
  const openLive = href && openFile ? openFile(href, sourcePath) : null;
  // The copy kept when the reply completed stands in once the file itself is gone, or where the
  // chat could never open it (written outside the project).
  const keptIndex =
    href && item?.kind === "assistant"
      ? (item.attachments?.findIndex(({ source }) => source === namedFileSource(href)) ?? -1)
      : -1;
  const kept = item?.attachments?.[keptIndex];
  if (item && kept && (gone || copyOpen || !openLive))
    return (
      <AttachmentPreview
        item={item}
        attachment={kept}
        index={keptIndex}
        label={content}
        autoOpen={gone || copyOpen}
        {...(copyOpen &&
          !gone && {
            onDone: () => {
              refocus.current = true;
              setCopyOpen(false);
            },
          })}
      />
    );
  // Named in the reply but stopped by a limit: once the file is gone, the link says why.
  const unkept =
    href && item?.kind === "assistant" && !kept
      ? item.unkept?.find(({ source }) => source === namedFileSource(href))?.reason
      : undefined;
  const liveTarget = openLive && fileTarget && href ? fileTarget(href, sourcePath) : null;
  const open =
    openLive && (kept || unkept) && connection && liveTarget
      ? () =>
          void fileTargetMissing(connection, liveTarget).then((missing) =>
            !missing ? openLive() : kept ? setGone(true) : setNote(true),
          )
      : openLive;
  // A file named in plain text that the chat cannot open stays as the agent wrote it.
  if (!open && "data-file-mention" in props) return <>{content}</>;
  // A file the chat cannot open (outside the project, or no project at all) reads as plain text:
  // following it would only land on a broken page inside the app.
  if (!href || (!open && isFileLink(href)))
    return href ? (
      // A press shows the reason, since a phone has no hover for the title to appear on.
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline cursor-help text-left underline decoration-dotted underline-offset-2 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
            title={`Outside this project: ${href}`}
          >
            {content}
          </button>
        </PopoverTrigger>
        <PopoverContent data-link-note className="break-words">
          Outside this project, so it cannot open here.
          <span className="mt-ds-1 block text-fg-secondary">{href}</span>
        </PopoverContent>
      </Popover>
    ) : (
      <span className="underline decoration-dotted underline-offset-2">{content}</span>
    );
  const pullRequest = open ? null : pullRequestLink(href);
  if (pullRequest) {
    const name = `${pullRequest.repository} #${pullRequest.number}`;
    const said = codeText(content).trim();
    // The agent's own words for the link stay beside the name, unless they are the address itself.
    const title = said && said !== href && said !== name && said !== `#${pullRequest.number}`;
    return (
      <LinkMenu
        open={() => void openExternal(href).catch(() => undefined)}
        openLabel="Open in browser"
        copy={href}
        copyLabel="Copy link"
      >
        <a
          {...props}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="chat-pull-request"
          aria-label={title ? `Pull request ${name}: ${said}` : `Pull request ${name}`}
        >
          <GitPullRequest className="size-ds-icon-xs shrink-0" aria-hidden="true" />
          <span>{name}</span>
          {title && <span className="text-fg-secondary">{content}</span>}
        </a>
      </LinkMenu>
    );
  }
  const target = liveTarget;
  const download =
    target && connection && canSaveFiles
      ? async (onProgress: (fraction: number) => void) =>
          void (await saveFile({
            name: target.path.split("/").pop() || "download",
            mime: "application/octet-stream",
            data: await downloadProjectFile(
              connection,
              await locateFileTarget(connection, target),
              onProgress,
            ),
          }))
      : undefined;
  const browse =
    target && connection && canOpenPages && isHtmlPath(target.path)
      ? () =>
          openPage(
            target.path.split("/").pop() || "page.html",
            locateFileTarget(connection, target).then((located) =>
              projectPage(connection, located),
            ),
          )
      : undefined;
  return (
    // Outside the menu, whose trigger must be the link itself.
    <Popover open={note} onOpenChange={(next) => !next && setNote(false)}>
      <LinkMenu
        open={open ?? (() => void openExternal(href).catch(() => undefined))}
        openLabel={open ? "Open file" : "Open in browser"}
        copy={target?.path ?? href}
        copyLabel={open ? "Copy path" : "Copy link"}
        download={download}
        browse={browse}
        openKept={kept ? () => setCopyOpen(true) : undefined}
      >
        <PopoverAnchor asChild>
          <a
            {...props}
            ref={link}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => {
              if (!open) return;
              event.preventDefault();
              open();
            }}
          >
            {content}
          </a>
        </PopoverAnchor>
      </LinkMenu>
      {unkept && (
        <PopoverContent data-link-note role="status">
          {UNKEPT[unkept]}
        </PopoverContent>
      )}
    </Popover>
  );
}
type LinkProps = ComponentProps<"a"> & { node?: unknown };

/** Why a file that is gone has no copy to open instead. The numbers are the daemon's limits. */
const UNKEPT: Record<UnkeptReason, string> = {
  size: `This file is gone. No copy was kept: a reply keeps ${Math.round(MAX_ATTACHMENT_READ_BYTES / 1024 / 1024)} MB of files.`,
  count: `This file is gone. No copy was kept: a reply keeps ${MAX_MESSAGE_IMAGES} files.`,
};

// Fixed components that read their message from MarkdownScope. Components built per render would
// be new element types each time, remounting every image and closing its viewer whenever the chat
// re-renders, which it does every second while an agent works.
/** A table as wide as the reply; one too wide for it scrolls sideways inside its own box. */
function MarkdownTable({ children, node: _node, ...props }: ComponentProps<"table"> & ExtraProps) {
  return (
    <div className="chat-table chat-scroll">
      <table {...props}>{children}</table>
    </div>
  );
}

const components: Components = {
  table: MarkdownTable,
  pre: CodeBlock,
  img: MarkdownImage,
  a: MarkdownLink,
  blockquote: MarkdownQuote,
};

// Shared messages come from another computer. They must not offer local file,
// attachment, preview or link actions on the viewer's machine.
const sharedComponents: Components = {
  ...components,
  a: ({ children }) => <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
};

export function AgentMarkdown({
  children,
  sourcePath,
  shared = false,
  item,
  streaming = item?.status === "running" ||
    (item?.kind === "assistant" && children.length < item.text.length),
}: {
  children: string;
  sourcePath?: string;
  shared?: boolean;
  streaming?: boolean;
  /** The agent message being shown, whose Markdown can refer to kept attachments. */
  item?: AgentItem;
}) {
  const openFile = useContext(FileLinkContext);
  const plugins = [
    remarkGfm,
    ...(shared || item?.kind === "assistant" ? [remarkHideBrowserComplete] : []),
    ...(streaming ? [remarkHideIncompleteLink] : []),
    // A partial file path must not become a link before the full destination arrives.
    ...(openFile && !shared ? [remarkFileMentions] : []),
  ];
  return (
    <MarkdownScope value={{ item, sourcePath, source: children }}>
      <div className="chat-markdown min-w-0 break-words">
        <Markdown
          remarkPlugins={plugins}
          // Attachment and image destinations are only matched against the files the daemon kept.
          urlTransform={(url, key) =>
            key === "src" ||
            url.startsWith("attachment:") ||
            linkedSession(url) ||
            (openFile &&
              (/^file:\/\//i.test(url) ||
                /^[a-z]:[\\/]/i.test(url) ||
                /^[^:/]+\.[^:/]+:\d+(?::\d+)?$/.test(url)))
              ? url
              : defaultUrlTransform(url)
          }
          components={shared ? sharedComponents : components}
        >
          {children}
        </Markdown>
      </div>
    </MarkdownScope>
  );
}

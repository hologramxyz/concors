import { MentionIcon } from "@/supervisor/mention-menu";
import { copyChips, type SupervisorReference } from "@/supervisor/reference-text";
import { SessionLinkContext, sessionLink } from "@/supervisor/session-link";
import { useContext, useMemo } from "react";
import { FileLinkContext, FileLinkTargetContext } from "@/files/context";
import {
  Children,
  createContext,
  isValidElement,
  useState,
  lazy,
  Suspense,
  type ComponentProps,
  type ReactNode,
} from "react";
import Markdown, {
  defaultUrlTransform,
  type Components,
  type ExtraProps,
  type Options,
} from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, ImageOff } from "lucide-react";
import type { AgentItem } from "@concors/protocol";
import { downloadProjectFile } from "@/files/download";
import { locateFileTarget } from "@/files/locate";
import { copyText } from "@/lib/clipboard";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { openExternal, openPreview } from "@/tauri/open-external";
import { canSaveFiles, saveFile } from "@/tauri";
import { LinkMenu } from "./link-menu";
import { isFileLink, localPreviewLink, previewLinkUrl } from "./preview-links";
import { remarkFileMentions } from "./file-mentions";
import { remarkOwnPaths } from "./own-paths";
import { OwnFolderContext } from "./short-path";
import { useHomePath } from "@/workspace/home-path";
import { InlineImage } from "./attachment-preview";
import { messageImageIndex } from "./message-images";
import { quotedSource } from "./markdown-quote";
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
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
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
function CodeBlock({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  const language = isValidElement<{ className?: string }>(child)
    ? child.props.className?.replace("language-", "")
    : undefined;
  return (
    <div data-panel className="my-4 overflow-hidden rounded-xl border bg-muted/50">
      <div
        data-code-header
        className="flex items-center justify-between border-b px-3 py-1 text-xs text-muted-foreground"
      >
        <span>{language ?? "Code"}</span>
        <CopyButton text={codeText(children).replace(/\n$/, "")} label="Copy code" />
      </div>
      <pre className="chat-scroll m-0! rounded-none! bg-transparent!">
        <Suspense fallback={children}>
          <HighlightedCode
            code={codeText(children).replace(/\n$/, "")}
            language={language ?? null}
          />
        </Suspense>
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
  return (
    <div data-panel className="chat-quote">
      <InsideQuote value>
        <blockquote>{children}</blockquote>
      </InsideQuote>
      {source !== undefined && start !== undefined && end !== undefined && (
        <CopyButton text={quotedSource(source, start, end)} label="Copy quote" />
      )}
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
      <ImageOff className="size-3.5 shrink-0" aria-hidden="true" />
      {alt || source || "Image"}
    </span>
  );
}

/**
 * A linked chat's name, led by its tab's mark. The mark is 16px, 4px before the name, centred on
 * the name's capitals (it sits 3px below the baseline), and kept on one line with the name's first
 * word. Only the name is underlined, as the link was, so the line never runs under the mark or the
 * gap.
 */
function ChatLinkName({
  reference,
  content,
}: {
  reference: SupervisorReference;
  content: ReactNode;
}) {
  const parts = Children.toArray(content);
  const [first, ...rest] = parts;
  const [, word = "", after = ""] =
    typeof first === "string" ? (/^(\S*)([\s\S]*)$/.exec(first) ?? []) : [];
  const lead = typeof first === "string" ? word : first;
  const tail = typeof first === "string" ? [after, ...rest] : rest;
  return (
    <>
      <span className="whitespace-nowrap">
        <span
          data-link-icon=""
          className="mr-[4px] inline-block size-[16px] align-[-3px] select-none *:size-auto"
        >
          <MentionIcon reference={reference} />
        </span>
        <span className="underline underline-offset-2">{lead}</span>
      </span>
      <span className="underline underline-offset-2">{tail}</span>
    </>
  );
}

function MarkdownLink({ children: content, href, node: _node, ...props }: LinkProps) {
  const openSession = useContext(SessionLinkContext);
  const openFile = useContext(FileLinkContext);
  const fileTarget = useContext(FileLinkTargetContext);
  const connection = useContext(TerminalConnectionContext);
  const { sourcePath, item } = useContext(MarkdownScope);
  const preview = href && connection ? localPreviewLink(href) : null;
  const previewUrl =
    preview && connection?.endpoint.kind === "remote"
      ? connection.previewUrl(preview.preview)
      : null;
  const targetSession = sessionLink(href);
  // A chat Supervisor links in its reply keeps the plain link, led by its tab's mark: not a
  // mention, so not a mention's chip. Its notices, and the replies they quote, show no mark.
  if (targetSession && openSession && item?.kind === "assistant")
    return (
      <button
        type="button"
        data-chat-link=""
        className="text-link"
        onClick={() => openSession(targetSession)}
      >
        <ChatLinkName
          reference={{ id: targetSession, kind: "Agent", label: codeText(content) }}
          content={content}
        />
      </button>
    );
  if (targetSession && openSession)
    return (
      <button
        type="button"
        className="text-link underline underline-offset-2"
        onClick={() => openSession(targetSession)}
      >
        {content}
      </button>
    );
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
  const open = href && openFile ? openFile(href, sourcePath) : null;
  // A file named in plain text that the chat cannot open stays as the agent wrote it.
  if (!open && "data-file-mention" in props) return <>{content}</>;
  // A file the chat cannot open (outside the project, or no project at all) reads as plain text:
  // following it would only land on a broken page inside the app.
  if (!href || (!open && isFileLink(href)))
    return (
      <span
        className="underline decoration-dotted underline-offset-2"
        title={href ? `Outside this project: ${href}` : undefined}
      >
        {content}
      </span>
    );
  const target = open && fileTarget ? fileTarget(href, sourcePath) : null;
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
  return (
    <LinkMenu
      open={open ?? (() => void openExternal(href).catch(() => undefined))}
      openLabel={open ? "Open file" : "Open in browser"}
      copy={target?.path ?? href}
      copyLabel={open ? "Copy path" : "Copy link"}
      download={download}
    >
      <a
        {...props}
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
    </LinkMenu>
  );
}
type LinkProps = ComponentProps<"a"> & { node?: unknown };

// Fixed components that read their message from MarkdownScope. Components built per render would
// be new element types each time, remounting every image and closing its viewer whenever the chat
// re-renders, which it does every second while an agent works.
const components: Components = {
  pre: CodeBlock,
  img: MarkdownImage,
  a: MarkdownLink,
  blockquote: MarkdownQuote,
};

const PLAIN = [remarkGfm];
// Only where files can open: elsewhere a mention would turn into a link to nowhere.
const WITH_FILE_MENTIONS = [remarkGfm, remarkFileMentions];

export function AgentMarkdown({
  children,
  sourcePath,
  item,
}: {
  children: string;
  sourcePath?: string;
  /** The agent message being shown, whose kept images its Markdown images refer to. */
  item?: AgentItem;
}) {
  const openFile = useContext(FileLinkContext);
  // In a bot's own chat, its own folder's paths from inside it, the whole path on hover.
  const own = useContext(OwnFolderContext);
  const home = useHomePath();
  const tilde = own ? home(own) : null;
  const base = openFile ? WITH_FILE_MENTIONS : PLAIN;
  const plugins = useMemo<NonNullable<Options["remarkPlugins"]>>(
    () =>
      own
        ? [
            [remarkOwnPaths, { folders: tilde && tilde !== own ? [own, tilde] : [own] }] as const,
            ...base,
          ]
        : base,
    [own, tilde, base],
  );
  return (
    <MarkdownScope value={{ item, sourcePath, source: children }}>
      <div className="chat-markdown min-w-0 break-words" onCopy={copyChips}>
        <Markdown
          remarkPlugins={plugins}
          // Image sources are only matched against the images the daemon kept, never loaded.
          urlTransform={(url, key) =>
            key === "src" ||
            !!sessionLink(url) ||
            (openFile &&
              (/^file:\/\//i.test(url) ||
                /^[a-z]:[\\/]/i.test(url) ||
                /^[^:/]+\.[^:/]+:\d+(?::\d+)?$/.test(url)))
              ? url
              : defaultUrlTransform(url)
          }
          components={components}
        >
          {children}
        </Markdown>
      </div>
    </MarkdownScope>
  );
}

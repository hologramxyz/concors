// An MCP Apps card in the chat: the HTML page an MCP tool names (`_meta.ui.resourceUri`), framed
// beside the call that produced it and connected to the host through the MCP Apps protocol.
//
// It wears the same frame and header as any other tool call, so a card reads as the result of
// that call; the header still opens the call's raw input and result. The page runs in a sandboxed
// frame on its own origin (`src-tauri/src/mcp_apps.rs`); everything it asks for comes through
// `AppBridge`: calls to its own server's tools, links (opened in the browser), and messages it
// sends into this chat. Display modes other than inline, and model context updates, are not
// offered yet.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, PanelsTopLeft, CircleX } from "lucide-react";
import {
  AppBridge,
  PostMessageTransport,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import type { CallToolResult, ReadResourceResult } from "@modelcontextprotocol/sdk/types.js";
import type { AgentItem, McpAppView } from "@concors/protocol";
import { openExternal, openMcpAppPage } from "@/tauri";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { cardMessages, type CardMessage } from "./mcp-card-message";
import { BrailleSpinner } from "./activity";
import { mcpAppCsp, mcpAppStyleVariables, mcpTool } from "./mcp-apps";
import { toolDisplayName, toolSummary } from "./tool-label";

/**
 * A card grows to the height it reports, as in Claude and ChatGPT: a research answer runs to several
 * sections, and a cap would hide all but the first behind a scroll inside the frame. This only stops
 * a runaway page from growing without end.
 */
const MAX_HEIGHT = 20_000;
/** How tall a card stands before it reports its own height. */
const INITIAL_HEIGHT = 120;

function hostContext(item: AgentItem, width: number): McpUiHostContext {
  const style = getComputedStyle(document.documentElement);
  const called = mcpTool(item);
  return {
    theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
    styles: { variables: mcpAppStyleVariables((token) => style.getPropertyValue(token)) },
    displayMode: "inline",
    availableDisplayModes: ["inline"],
    // Width is fixed by the chat column; height is the card's own.
    containerDimensions: { maxWidth: width },
    platform: "desktop",
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    toolInfo: {
      id: item.id,
      tool: { name: called?.tool ?? item.text, inputSchema: { type: "object" } },
    },
  } as McpUiHostContext;
}

function toolArguments(item: AgentItem): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(item.presentation?.input ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The result the card is handed: as the server sent it, or the text the CLI reported. */
function toolResult(item: AgentItem): CallToolResult {
  const structured = item.presentation?.mcpResult;
  if (structured) return structured as CallToolResult;
  return {
    content: [{ type: "text", text: item.presentation?.output ?? item.text }],
    ...(item.status === "failed" ? { isError: true } : {}),
  };
}

export function McpAppCard({
  item,
  view,
  running,
}: {
  item: AgentItem;
  view: McpAppView;
  running: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const frame = useRef<HTMLIFrameElement>(null);
  const bridge = useRef<AppBridge | null>(null);
  const ready = useRef(false);
  const sent = useRef<{ input: boolean; result: boolean }>({ input: false, result: false });
  const [height, setHeight] = useState(INITIAL_HEIGHT);
  const [failed, setFailed] = useState<string | null>(null);
  const [proposal, setProposal] = useState<CardMessage | null>(null);
  const [open, setOpen] = useState(false);
  // The latest item, for handlers set up once per card.
  const latest = useRef(item);
  useLayoutEffect(() => {
    latest.current = item;
  });

  // Tell the card what the call was and how it ended, once it is listening; never twice.
  const deliver = () => {
    const current = bridge.current;
    const now = latest.current;
    if (!current || !ready.current) return;
    if (!sent.current.input) {
      sent.current.input = true;
      void current.sendToolInput({ arguments: toolArguments(now) });
    }
    if (sent.current.result) return;
    if (now.status === "completed" || now.status === "failed") {
      sent.current.result = true;
      void current.sendToolResult(toolResult(now));
    } else if (now.status === "interrupted") {
      sent.current.result = true;
      void current.sendToolCancelled({ reason: "The call was stopped." });
    }
  };

  useLayoutEffect(() => {
    const element = frame.current;
    const target = element?.contentWindow;
    if (!element || !target || !connection) return;
    const sessionId = item.sessionId;
    const called = mcpTool(item);
    if (!called) return;
    const width = element.parentElement?.clientWidth ?? 640;
    const host = new AppBridge(
      null,
      { name: "Concors", version: "1.0.0" },
      { message: { text: {} }, openLinks: {}, serverTools: {}, serverResources: {}, logging: {} },
      { hostContext: hostContext(item, width) },
    );
    bridge.current = host;
    sent.current = { input: false, result: false };
    const ask = async (operation: Parameters<typeof connection.requestAgent>[0]) => {
      const result = await connection.requestAgent(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      return result.outcome;
    };
    host.addEventListener("initialized", () => {
      ready.current = true;
      deliver();
    });
    host.addEventListener("sizechange", ({ height: reported }) => {
      if (typeof reported === "number" && reported > 0) setHeight(Math.min(reported, MAX_HEIGHT));
    });
    host.oncalltool = async ({ name, arguments: args }) =>
      (
        await ask({
          kind: "mcp-app-call",
          sessionId,
          server: called.server,
          tool: name,
          arguments: args ?? {},
        })
      ).mcpAppResult as CallToolResult;
    host.onreadresource = async ({ uri }) =>
      (await ask({ kind: "mcp-app-read", sessionId, server: called.server, uri }))
        .mcpAppResult as ReadResourceResult;
    host.onopenlink = async ({ url }) => {
      if (!/^https?:\/\//i.test(url)) throw new Error("Only web links can be opened.");
      await openExternal(url);
      return {};
    };
    const messages = cardMessages(setProposal, (text) => ask({ kind: "send", sessionId, text }));
    host.onmessage = async ({ content }, { signal }) => {
      if (content.some((block) => block.type !== "text")) return { isError: true };
      const text = content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n");
      return messages.request(text, signal);
    };
    // Accepted so a card that offers context does not fail; Concors does not pass it on yet.
    host.onupdatemodelcontext = async () => ({});

    // Follow the app's theme while the card is open.
    const themeWatch = new MutationObserver(() => {
      const next = hostContext(latest.current, element.parentElement?.clientWidth ?? width);
      void host.sendHostContextChange({
        ...(next.theme ? { theme: next.theme } : {}),
        ...(next.styles ? { styles: next.styles } : {}),
      });
    });
    themeWatch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    let page: { close: () => void } | null = null;
    let gone = false;
    void (async () => {
      try {
        await host.connect(new PostMessageTransport(target, target));
        const opened = await openMcpAppPage(view.html, mcpAppCsp(view.csp));
        if (gone) return opened.close();
        page = opened;
        element.src = opened.url;
      } catch (cause) {
        setFailed(cause instanceof Error ? cause.message : "The card could not open.");
      }
    })();
    return () => {
      gone = true;
      messages.close();
      themeWatch.disconnect();
      bridge.current = null;
      ready.current = false;
      const done = () => {
        void host.close();
        page?.close();
      };
      // Give the card a moment to save itself, as the spec asks, without holding up the chat.
      void Promise.race([
        host.teardownResource({}).catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]).finally(done);
    };
    // One bridge per card page; a later item update reaches it through `deliver`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, view.html, item.id]);

  useEffect(deliver, [item.status]);

  const animated = running;
  return (
    <article
      data-tool-status={item.status}
      aria-busy={running}
      aria-label="Tool call"
      data-mcp-app={view.uri}
      className="overflow-hidden rounded-ds-md border bg-surface-raised"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-ds-2 px-ds-3 py-ds-2 text-left"
      >
        {animated ? (
          <BrailleSpinner />
        ) : item.status === "failed" ? (
          <CircleX className="size-ds-icon-sm shrink-0 text-status-danger-mark" />
        ) : (
          <PanelsTopLeft className="size-ds-icon-sm shrink-0 text-fg-secondary" />
        )}
        <span className={`shrink-0 text-ui font-medium ${animated ? "agent-shimmer" : ""}`}>
          {toolDisplayName(item.title)}
        </span>
        <span
          className={`min-w-0 flex-1 truncate text-ui text-fg-secondary ${animated ? "agent-shimmer" : ""}`}
        >
          {toolSummary(item)}
        </span>
        {item.status === "failed" || item.status === "interrupted" ? (
          <span className="text-xs text-fg-secondary">{item.status}</span>
        ) : null}
        <ChevronRight
          className={`size-ds-icon-xs shrink-0 text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div className="border-t px-ds-3 py-ds-2">
          <p className="mb-1 text-xs text-fg-secondary">Input</p>
          <pre className="mb-2 max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap">
            {item.presentation?.input}
          </pre>
          <p className="mb-1 text-xs text-fg-secondary">
            {item.status === "failed" ? "Error" : "Result"}
          </p>
          <pre className="max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap">
            {item.presentation?.output}
          </pre>
        </div>
      )}
      <div className={`border-t ${view.prefersBorder === false ? "" : "bg-surface-raised"}`}>
        {failed ? (
          <p className="px-ds-3 py-ds-2 text-ui text-fg-secondary">{failed}</p>
        ) : (
          <iframe
            ref={frame}
            title={`${toolDisplayName(item.title)} card`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className="block w-full border-0"
            style={{ height }}
          />
        )}
      </div>
      {proposal && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) proposal.decide(false);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Send this message to the chat?</DialogTitle>
              <DialogDescription>
                The card from {mcpTool(item)?.server} wants to send this as you.
              </DialogDescription>
            </DialogHeader>
            <p className="selectable max-h-[45vh] overflow-auto rounded-ds-md bg-fill-control p-ds-3 text-ui wrap-anywhere whitespace-pre-wrap">
              {proposal.text}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => proposal.decide(false)}>
                Cancel
              </Button>
              <Button onClick={() => proposal.decide(true)}>Send message</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </article>
  );
}

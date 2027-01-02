import { osc52Text, terminalClipboardHandler } from "./clipboard";
import { openExternal, readClipboardImage, readClipboardText, writeClipboardText } from "@/tauri";
import { LinkMenu } from "@/agents/link-menu";
import { openableLink } from "./links";
import { ATTACHMENT_LIMIT_BYTES, fileBase64, fitImage } from "@/agents/image-attachment";
import { carriesFiles } from "@/window/file-drops";
import { terminalTheme } from "./theme";
import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTabVisible } from "@/workspace/tab-visibility";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import {
  TERMINAL_IMAGE_PASTE_CAPABILITY,
  type TerminalInfo,
  type TerminalOperation,
} from "@concors/protocol";
import { TerminalConnectionContext } from "./connection-context";
import "@xterm/xterm/css/xterm.css";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { MobileTerminalControls } from "./mobile-controls";
import { typingOutsidePanes } from "@/workspace/typing-outside-panes";

export function TerminalSurface({
  sessionId,
  canEdit,
  onRestart,
  restartBusy,
  launchError,
  recovering = false,
}: {
  sessionId: string;
  canEdit: boolean;
  onRestart: () => void;
  restartBusy: boolean;
  launchError: string | null;
  recovering?: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const [rendererVersion, setRendererVersion] = useState(0);
  const controls = useRef<{ focus(): void; key(data: string): void; stop(): Promise<void> } | null>(
    null,
  );
  const visible = useTabVisible();
  const refresh = useRef<(() => void) | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<TerminalInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  /** Whether the session has been running on this connection. */
  const [alive, setAlive] = useState(false);
  const [dropping, setDropping] = useState(false);
  /** The link under the pointer, and the one a right-click menu was opened on. */
  const [link, setLink] = useState<string | null>(null);
  const [menuLink, setMenuLink] = useState("");
  const isRecovering = recovering || session?.status === "interrupted";
  const online = useSyncExternalStore(
    useCallback(
      (listener: () => void) => connection?.subscribe(listener) ?? (() => undefined),
      [connection],
    ),
    () => connection?.state.status === "ready",
  );
  // The line over the page speaks for a machine that is away, once for all its panes. A session lost
  // while its connection holds is a machine that is stopping, whose socket closes soon after.
  const restoring = isRecovering && online && !alive;

  useLayoutEffect(() => {
    if (!host.current || !connection) return;
    let disposed = false,
      owner = false,
      sequence = -1,
      viewerId = "",
      snapshotPending = false,
      running = false,
      agent = false;
    let claiming: Promise<void> | null = null;
    let activateAfterClaim = false;
    let queuedInput = "";
    // The terminal takes focus before its first snapshot says whether the session runs; keys typed
    // in that moment are kept and sent once it does, rather than lost, and dropped if it does not.
    let earlyInput = "";
    // A click opens a link in the browser: xterm's own handler asks with confirm() and opens a
    // window, neither of which the app's webview does. Only the left button opens one, since
    // xterm reports every button, and a right-click shows the menu to open or copy it.
    // Hyperlinks (OSC 8, as agy and Claude Code print) carry their whole address, so copying
    // one is whole even where the program drew it across two lines.
    const openLink = (event: MouseEvent, uri: string) => {
      if (event.button === 0 && openableLink(uri)) void openExternal(uri).catch(report);
    };
    const linkHover = {
      hover: (_event: MouseEvent, uri: string) => setLink(openableLink(uri) ? uri : null),
      leave: () => setLink(null),
    };
    const terminal = new Terminal({
      linkHandler: { activate: openLink, ...linkHover },
      cursorBlink: true,
      cursorStyle: "block",
      cursorInactiveStyle: "outline",
      fontSize: 12,
      fontWeight: 400,
      fontWeightBold: 600,
      lineHeight: 1.1,
      fontFamily: '"Geist Mono Variable", "SF Mono", Consolas, monospace',
      scrollback: 1000,
      // Off, as xterm's default: screen reader mode leaves every typed key in xterm's hidden
      // textarea, and an input method's keystroke (macOS autocorrect, a Chinese or Japanese IME)
      // then sends that whole text again, so prompts showed up typed twice.
      screenReaderMode: false,
      theme: terminalTheme(),
      // Takes keys from the start: those typed before the first snapshot are held (`earlyInput`).
      disableStdin: false,
      // A program that captures the mouse (Claude Code's sign-in screen, vim, htop) takes plain
      // drags for itself; on macOS, Option-drag still selects the screen's text to copy, as
      // Shift-drag does elsewhere.
      macOptionClickForcesSelection: true,
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    // Addresses printed as plain text, which a shell's programs mostly do.
    terminal.loadAddon(new WebLinksAddon(openLink, linkHover));
    const element = host.current;
    const isVisible = () => element.getClientRects().length > 0 && !element.closest("[inert]");
    terminal.open(element);
    fit.fit();
    const themeObserver = new MutationObserver(() => {
      terminal.options.theme = terminalTheme();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-color-theme"],
    });
    void document.fonts.ready.then(() => {
      if (disposed || !isVisible()) return;
      fit.fit();
      if (owner) void request({ kind: "resize", sessionId, ...dimensions() }).catch(report);
    });
    const report = (cause: unknown) => {
      if (!disposed && connection.state.status === "ready")
        setError(cause instanceof Error ? cause.message : "Terminal request failed");
    };
    const canPaste = () =>
      !disposed &&
      running &&
      connection.state.status === "ready" &&
      isVisible() &&
      document.activeElement === terminal.textarea;
    // The CLI agent may run on another machine, so its own clipboard is not the viewer's. Store the
    // image there and paste its path, which Claude Code, Codex and OpenCode all attach as an image.
    const pasteImage = async () => {
      const image = await readClipboardImage();
      if (!image) return false;
      try {
        const file = await fitImage(image, "Pasted image");
        const result = await connection.requestTerminal(
          {
            kind: "paste-image",
            sessionId,
            image: { name: file.name, mime: file.type, data: await fileBase64(file) },
          },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        if (result.outcome.path && canPaste()) terminal.paste(result.outcome.path);
      } catch (cause) {
        report(cause);
      }
      return true;
    };
    const canDropImages = () =>
      !disposed &&
      running &&
      connection.state.status === "ready" &&
      !!connection.state.daemon.capabilities?.includes(TERMINAL_IMAGE_PASTE_CAPABILITY);
    // Dropping images pastes their paths, as dropping a file does in other terminals. The CLI may
    // run on another machine, so each image is stored there first, as a pasted one is.
    const dropImages = async (files: File[]) => {
      terminal.focus();
      activate();
      try {
        const paths: string[] = [];
        for (const file of files) {
          const image = await terminalImage(file);
          const result = await connection.requestTerminal(
            {
              kind: "paste-image",
              sessionId,
              image: { name: image.name, mime: image.type, data: await fileBase64(image) },
            },
            crypto.randomUUID(),
          );
          if (result.outcome.status === "error") throw new Error(result.outcome.message);
          if (result.outcome.path) paths.push(result.outcome.path);
        }
        if (!paths.length || disposed || !running) return;
        if (!owner && !claiming) claim();
        terminal.paste(paths.join(" "));
      } catch (cause) {
        report(cause);
      }
    };
    let dragDepth = 0;
    const dragOver = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer) || !canDropImages()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const dragEnter = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer) || !canDropImages()) return;
      if (dragDepth++ === 0) setDropping(true);
    };
    const dragLeave = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer) || dragDepth === 0) return;
      if (--dragDepth === 0) setDropping(false);
    };
    const drop = (event: DragEvent) => {
      dragDepth = 0;
      setDropping(false);
      if (!carriesFiles(event.dataTransfer) || !canDropImages()) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []);
      const images = files.filter((file) => file.type.startsWith("image/"));
      if (images.length < files.length)
        setError("Only images can be dropped into a terminal. Their paths are pasted for the CLI.");
      else setError(null);
      if (images.length) void dropImages(images);
    };
    element.addEventListener("dragenter", dragEnter);
    element.addEventListener("dragover", dragOver);
    element.addEventListener("dragleave", dragLeave);
    element.addEventListener("drop", drop);
    // Programs copy through the terminal with OSC 52: Claude Code sends a sign-in URL that way
    // (press "c"), and the text selected inside it, which a drag selects when it has the mouse.
    // Running on the machine, they cannot reach this computer's clipboard otherwise. Only the
    // terminal someone is using may copy, so a program left running elsewhere cannot overwrite
    // the clipboard behind their back.
    const osc52 = terminal.parser.registerOscHandler(52, (data) => {
      const text = osc52Text(data);
      if (text && !disposed && isVisible() && document.activeElement === terminal.textarea)
        void writeClipboardText(text).catch(report);
      return true;
    });
    terminal.attachCustomKeyEventHandler(
      terminalClipboardHandler({
        terminal,
        read: readClipboardText,
        write: writeClipboardText,
        canPaste,
        pasteImage: {
          enabled: () =>
            agent &&
            connection.state.status === "ready" &&
            !!connection.state.daemon.capabilities?.includes(TERMINAL_IMAGE_PASTE_CAPABILITY),
          paste: pasteImage,
        },
        report,
      }),
    );
    const request = async (operation: TerminalOperation) => {
      const result = await connection.requestTerminal(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      return result.outcome.sessions;
    };
    const attach = () => {
      if (
        snapshotPending ||
        disposed ||
        connection.state.status !== "ready" ||
        !connection.workspace
      )
        return;
      snapshotPending = true;
      void request({ kind: "attach", sessionId })
        .catch(report)
        .finally(() => {
          snapshotPending = false;
        });
    };
    const dimensions = () => {
      const proposed = fit.proposeDimensions();
      return {
        cols: Math.max(10, Math.min(240, proposed?.cols ?? 80)),
        rows: Math.max(2, Math.min(100, proposed?.rows ?? 24)),
      };
    };
    const sendInput = (data: string) => {
      for (let offset = 0; offset < data.length; offset += 8192)
        connection.sendTerminalInput(sessionId, data.slice(offset, offset + 8192));
    };
    const claim = (ifUnowned = false) => {
      if (disposed || !running || connection.state.status !== "ready") return;
      if (claiming) {
        if (!ifUnowned) activateAfterClaim = true;
        return;
      }
      setError(null);
      claiming = request({ kind: "claim", sessionId, ifUnowned, ...dimensions() })
        .then(() => {
          if (disposed || !owner) return;
          if (queuedInput) sendInput(queuedInput);
          // A split can remount this terminal while keyboard focus has moved to its sibling.
          // Acquiring control must not steal that newer focus (or focus from an open dialog).
          const focused = document.activeElement;
          const focusedPane = focused?.closest("[data-pane-id]");
          const ownPane = element.closest("[data-pane-id]");
          const editingInOwnPane =
            ownPane !== null &&
            focusedPane === ownPane &&
            focused instanceof HTMLElement &&
            (focused.matches("input, textarea") || focused.isContentEditable);
          // A pane that was just split off is still waiting for its input (pane-layout.tsx).
          const pending = document.querySelector("[data-focus-pending]");
          if (
            document.visibilityState === "visible" &&
            isVisible() &&
            // A shortcut dialog dispatches its command after it closes; don't take focus in
            // that interval. Other closing menus no longer hold focus.
            !focused?.closest(
              '[data-shortcut-dialog], [role="dialog"]:not([data-state="closed"]), [role="alertdialog"], [role="menu"]:not([data-state="closed"])',
            ) &&
            (!focusedPane || focusedPane === ownPane) &&
            !editingInOwnPane &&
            !typingOutsidePanes(focused) &&
            (!pending || pending === ownPane)
          )
            terminal.focus();
        })
        .catch(report)
        .finally(() => {
          claiming = null;
          if (activateAfterClaim && !owner && !disposed) {
            activateAfterClaim = false;
            claim();
          } else {
            activateAfterClaim = false;
            queuedInput = "";
          }
        });
    };
    // Focusing/clicking a terminal is the user's intent to type; no separate control button.
    const activate = () => {
      if (!owner) claim();
    };
    controls.current = {
      focus() {
        terminal.focus();
        activate();
      },
      key(data) {
        if (!running) return;
        if (owner && !claiming) sendInput(data);
        else {
          queuedInput += data;
          claim();
        }
      },
      async stop() {
        await request({ kind: "stop", sessionId });
      },
    };
    element.addEventListener("pointerdown", activate);
    element.addEventListener("focusin", activate);
    element.addEventListener("keydown", activate, true);
    const unsubscribe = connection.onTerminal((event) => {
      if (disposed) return;
      if (event.type === "terminal.snapshot" && event.session.id === sessionId) {
        const scrollFromBottom = terminal.buffer.active.baseY - terminal.buffer.active.viewportY;
        sequence = event.sequence;
        running = event.session.status === "running";
        agent = (event.session.detectedAgent ?? event.session.profile) !== "shell";
        viewerId = event.viewerId;
        owner = event.ownerId === viewerId;
        terminal.resize(event.session.cols, event.session.rows);
        // Queue the reset with its snapshot so back-to-back attaches cannot replay
        // two screens after a synchronous reset raced ahead of queued xterm writes.
        terminal.write("\x1bc" + event.data, () => {
          if (!disposed && scrollFromBottom > 0)
            terminal.scrollToLine(Math.max(0, terminal.buffer.active.baseY - scrollFromBottom));
        });
        terminal.options.disableStdin = !running;
        setSession(event.session);
        setError(null);
        setReconnecting(false);
        if (running) setAlive(true);
        const early = earlyInput;
        earlyInput = "";
        if (running && early) {
          if (owner && !claiming) sendInput(early);
          else {
            queuedInput += early;
            claim();
          }
        } else if (running && event.ownerId === null && isVisible()) claim(true);
      } else if (event.type === "terminal.output" && event.sessionId === sessionId) {
        if (event.sequence <= sequence) return;
        if (event.sequence !== sequence + 1) {
          attach();
          return;
        }
        sequence = event.sequence;
        terminal.write(event.data);
      } else if (event.type === "terminal.owner" && event.sessionId === sessionId) {
        owner = event.ownerId === viewerId;
        terminal.resize(event.cols, event.rows);
        terminal.options.disableStdin = !running;
      } else if (event.type === "terminal.state" && event.session.id === sessionId) {
        setSession(event.session);
        running = event.session.status === "running";
        agent = (event.session.detectedAgent ?? event.session.profile) !== "shell";
        if (running) setAlive(true);
        // A session still starting will run; its keys are held until the snapshot, not refused.
        if (!running && event.session.status !== "starting") terminal.options.disableStdin = true;
      } else if (event.type === "terminal.error" && event.sessionId === sessionId)
        setError(event.message);
    });
    const input = terminal.onData((data) => {
      if (disposed) return;
      if (sequence < 0) {
        if (earlyInput.length + data.length <= 16384) earlyInput += data;
        return;
      }
      if (!running) return;
      try {
        // Ownership can arrive before the claim reply. Keep later keys behind buffered keys.
        if (claiming && queuedInput.length + data.length <= 16384) queuedInput += data;
        else if (owner && !claiming) sendInput(data);
      } catch (cause) {
        report(cause);
      }
    });
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    refresh.current = () => {
      if (disposed || !isVisible()) return;
      fit.fit();
      terminal.refresh(0, terminal.rows - 1);
      if (owner) void request({ kind: "resize", sessionId, ...dimensions() }).catch(report);
      else if (running) claim(true);
    };
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      if (owner && isVisible())
        resizeTimer = setTimeout(() => {
          if (!disposed && owner && isVisible())
            void request({ kind: "resize", sessionId, ...dimensions() }).catch(report);
        }, 100);
    });
    observer.observe(host.current);
    const unsubscribeWorkspace = connection.subscribeWorkspace(() => {
      if (sequence < 0) attach();
    });
    const unsubscribeState = connection.subscribe((state) => {
      if (state.status !== "ready") {
        setReconnecting(true);
        setAlive(false);
        setError(null);
        terminal.options.disableStdin = true;
        queuedInput = "";
        earlyInput = "";
        running = false;
        sequence = -1;
        snapshotPending = false;
        owner = false;
      }
    });
    attach();
    return () => {
      disposed = true;
      refresh.current = null;
      clearTimeout(resizeTimer);
      observer.disconnect();
      themeObserver.disconnect();
      element.removeEventListener("pointerdown", activate);
      element.removeEventListener("focusin", activate);
      element.removeEventListener("keydown", activate, true);
      element.removeEventListener("dragenter", dragEnter);
      element.removeEventListener("dragover", dragOver);
      element.removeEventListener("dragleave", dragLeave);
      element.removeEventListener("drop", drop);
      input.dispose();
      osc52.dispose();
      unsubscribe();
      unsubscribeWorkspace();
      unsubscribeState();
      if (connection.state.status === "ready" && connection.workspace)
        void request({ kind: "detach", sessionId }).catch(() => undefined);
      terminal.dispose();
      controls.current = null;
      setLink(null);
    };
  }, [connection, sessionId, rendererVersion]);
  useLayoutEffect(() => {
    if (visible) refresh.current?.();
  }, [visible]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {restoring && !launchError && (
        <span
          role="status"
          className="absolute top-2 right-3 z-10 rounded bg-background/90 px-2 py-1 text-xs text-muted-foreground"
        >
          Reconnecting…
        </span>
      )}
      {session && !isRecovering && !["running", "starting"].includes(session.status) && (
        <div className="flex items-center justify-between border-b px-3 py-2 text-xs text-muted-foreground">
          <span>{session.status === "exited" ? "Session ended" : "Session failed"}</span>
          <Button
            type="button"
            disabled={!canEdit || restartBusy}
            onClick={onRestart}
            variant="outline"
          >
            {restartBusy ? "Starting…" : "Start new session"}
          </Button>
        </div>
      )}
      {(launchError || (!isRecovering && (error || session?.error))) && (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 px-2 py-1 text-xs text-destructive"
        >
          <span>{launchError ?? error ?? session?.error}</span>
          {isRecovering && (
            <Button
              type="button"
              disabled={!canEdit || restartBusy}
              onClick={onRestart}
              variant="outline"
            >
              Retry connection
            </Button>
          )}
        </div>
      )}
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--terminal-background)] p-2">
        {dropping && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-md border border-dashed border-primary bg-background/80 text-sm font-medium text-primary"
          >
            Drop images to paste their paths
          </div>
        )}
        <LinkMenu
          disabled={!link}
          open={() => void openExternal(menuLink).catch(() => setError("Could not open the link"))}
          openLabel="Open link"
          copy={menuLink}
          copyLabel="Copy link"
        >
          <div
            ref={host}
            aria-label="Terminal output"
            aria-busy={!session || isRecovering || reconnecting}
            className="concors-terminal h-full w-full overflow-hidden"
            onContextMenuCapture={() => setMenuLink(link ?? "")}
          />
        </LinkMenu>
      </div>
      {compact && (
        <MobileTerminalControls
          disabled={!canEdit || session?.status !== "running"}
          onFocus={() => controls.current?.focus()}
          onKey={(data) => controls.current?.key(data)}
          onReload={() => setRendererVersion((value) => value + 1)}
          onStop={async () => {
            if (!controls.current) throw new Error("Terminal is disconnected");
            await controls.current.stop();
          }}
        />
      )}
    </div>
  );
}

/**
 * An image as the machine stores it for a terminal: PNG, JPEG, WebP or GIF of 1 MB at most. Other
 * still images, and larger ones, are redrawn and shrunk to fit; a large GIF cannot keep its frames.
 */
async function terminalImage(file: File): Promise<File> {
  if (/^image\/(png|jpeg|webp|gif)$/.test(file.type) && file.size <= ATTACHMENT_LIMIT_BYTES)
    return file;
  if (file.type === "image/gif")
    throw new Error(`${file.name} is a GIF over 1 MB, too large to paste into a terminal.`);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} could not be read as an image.`);
  });
  try {
    return await fitImage(bitmap, file.name.replace(/\.[^.]+$/, "") || "image");
  } finally {
    bitmap.close();
  }
}

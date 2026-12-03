import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { LoaderCircle } from "lucide-react";
import { ApiError, type WatchLinkAccess } from "@concors/api-client";
import { machineHost } from "@concors/client-core";
import type { ConnectionState, DaemonConnection } from "@concors/daemon-client";
import { api } from "@/auth/api";
import { AuthScreen } from "@/auth/auth-screen";
import { useAuth } from "@/auth/use-auth";
import { useSignInOptions } from "@/auth/sign-in";
import { AgentsProvider } from "@/agents/state";
import { useAgents } from "@/agents/context";
import { Chat } from "@/agents/chat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ShortcutProvider } from "@/shortcuts/provider";
import { connectHost } from "@/daemon/connect-host";
import { CLIENT_INFO } from "@/daemon/use-daemon-connection";
import { resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { ColorThemeProvider } from "@/theme/color-theme-provider";
import { useColorThemePreference } from "@/theme/use-color-theme";
import { useTheme } from "@/theme/use-theme";
import { StandaloneWindowBar } from "@/window/controls";
import { machineOf } from "./shared";
import { WatchingByLinkContext } from "./watching-by-link";

/*
 * A chat opened from its watch link (docs/watch-links.md): the chat alone, live and read only, for
 * a signed-in member of the team. No files, terminals, previews or composer: the machine lets a
 * link token read that one chat and nothing else, and cuts it the moment the link is turned off.
 */

type Opened =
  | { kind: "opening" }
  | { kind: "open"; access: WatchLinkAccess }
  | { kind: "off" }
  | { kind: "outside" }
  | { kind: "failed"; message: string };

export function WatchLinkPage({ id }: { id: string }) {
  const theme = useTheme();
  const colorTheme = useColorThemePreference();
  const auth = useAuth(api);
  const { unavailable, apple } = useSignInOptions(api);
  const signedIn = auth.state.status === "signed-in";
  return (
    <ColorThemeProvider
      connection={null}
      mode={theme.resolved}
      selection={colorTheme.selection}
      onSelect={colorTheme.select}
    >
      <ShortcutProvider>
        <TooltipProvider>
          <div className="flex h-dvh flex-col bg-background text-foreground">
            <StandaloneWindowBar />
            {signedIn ? (
              <WatchLinkChat id={id} frame={pageFrame} />
            ) : (
              <AuthScreen
                state={auth.state}
                onSignIn={auth.signIn}
                signInUnavailable={unavailable}
                appleAvailable={apple}
                onRetry={() => void auth.refresh()}
              />
            )}
          </div>
        </TooltipProvider>
      </ShortcutProvider>
    </ColorThemeProvider>
  );
}

/**
 * How a watched chat is framed: alone in its window, beside a conversation, or on a page of the
 * app. `chat` is null until the chat itself shows (while opening, or when it cannot be watched);
 * `body` is the chat, or what stands in for it.
 */
export type WatchFrame = (props: {
  chat: { name: string; owner: string } | null;
  body: ReactNode;
}) => ReactNode;

/**
 * What to show instead of the link's read-only view, once the link says which chat it is: wait a
 * moment longer, show something else (the chat with the person's own access), or null for the
 * link's view.
 */
export type WatchLinkInstead = (
  access: WatchLinkAccess,
) => { kind: "wait" } | { kind: "show"; node: ReactNode } | null;

/** Inside the app the notices sit under the frame's own heading; alone, they are the page's. */
const Embedded = createContext(false);

/**
 * A chat opened from its watch link, in whatever frame the caller gives it: "Opening the chat…",
 * then the chat live and read only, or why it cannot be watched (another team, turned off, gone,
 * the machine offline). Used by the standalone page and by the app, which opens links in place.
 */
export function WatchLinkChat({
  id,
  frame,
  embedded = false,
  instead,
}: {
  id: string;
  frame: WatchFrame;
  embedded?: boolean;
  instead?: WatchLinkInstead | undefined;
}) {
  return (
    <Embedded value={embedded}>
      <WatchLink id={id} frame={frame} instead={instead} />
    </Embedded>
  );
}

function WatchLink({
  id,
  frame,
  instead,
}: {
  id: string;
  frame: WatchFrame;
  instead: WatchLinkInstead | undefined;
}) {
  const [opened, setOpened] = useState<Opened>({ kind: "opening" });
  const [attempt, setAttempt] = useState(0);
  const turnedOff = useCallback(() => setOpened({ kind: "off" }), []);
  useEffect(() => {
    let current = true;
    api
      .openWatchLink(id)
      .then((access) => current && setOpened({ kind: "open", access }))
      .catch((cause: unknown) => {
        if (!current) return;
        if (cause instanceof ApiError && cause.status === 403) setOpened({ kind: "outside" });
        else if (cause instanceof ApiError && (cause.status === 404 || cause.status === 410))
          setOpened({ kind: "off" });
        else
          setOpened({
            kind: "failed",
            message: cause instanceof Error ? cause.message : "Could not open the link",
          });
      });
    return () => {
      current = false;
    };
  }, [id, attempt]);
  const other = opened.kind === "open" ? instead?.(opened.access) : null;
  if (other?.kind === "show") return other.node;
  if (opened.kind === "open" && !other)
    return <WatchedChat id={id} access={opened.access} onTurnedOff={turnedOff} frame={frame} />;
  const body =
    opened.kind === "off" ? (
      <TurnedOff />
    ) : opened.kind === "outside" ? (
      <Notice title="This link is for another team">
        Only members of the team this chat belongs to can watch it. Ask whoever sent the link to
        invite you.
      </Notice>
    ) : opened.kind === "failed" ? (
      <Notice
        title="Could not open this chat"
        action={
          <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </Button>
        }
      >
        {opened.message}
      </Notice>
    ) : (
      <Connecting>Opening the chat…</Connecting>
    );
  return frame({ chat: null, body });
}

function WatchedChat({
  id,
  access,
  onTurnedOff,
  frame,
}: {
  id: string;
  access: WatchLinkAccess;
  onTurnedOff: () => void;
  frame: WatchFrame;
}) {
  const [transport, setTransport] = useState<DaemonConnection | null>(null);
  const [state, setState] = useState<ConnectionState>({ status: "connecting" });
  const [ready, setReady] = useState(false);
  const machine = access.machine;
  const endpoint = useMemo(() => {
    try {
      return machine.hostname ? resolveHostEndpoint(machineHost(machine), null) : null;
    } catch {
      return null;
    }
  }, [machine]);
  useEffect(() => {
    if (!endpoint) return;
    const handle = connectHost({
      endpoint,
      machineId: machine.id,
      // Every socket gets a fresh token for this link; once it is off, the control plane says no.
      api: { mintMachineToken: async () => ({ token: (await api.openWatchLink(id)).token }) },
      client: CLIENT_INFO,
      isOnline: () => navigator.onLine,
      onState: (next) => {
        setState(next);
        if (next.status === "error" && next.error.message === "Access revoked") onTurnedOff();
      },
      onTransport: setTransport,
      onWorkspace: () => setReady(true),
    });
    return () => handle.dispose();
  }, [endpoint, machine.id, id, onTurnedOff]);
  const owner = machineOf(access.link.ownerName || "Teammate");
  if (!endpoint || (state.status === "error" && !ready))
    return frame({
      chat: null,
      body: (
        <Notice title={`${owner} is offline`}>
          This chat shows here again when it is back on.
        </Notice>
      ),
    });
  return (
    <WatchingByLinkContext value>
      <TerminalConnectionContext value={transport}>
        <AgentsProvider connection={transport}>
          {ready && transport ? (
            <WatchedChatBody sessionId={access.link.sessionId} owner={owner} frame={frame} />
          ) : (
            frame({ chat: null, body: <Connecting>Connecting to {owner}…</Connecting> })
          )}
        </AgentsProvider>
      </TerminalConnectionContext>
    </WatchingByLinkContext>
  );
}

function WatchedChatBody({
  sessionId,
  owner,
  frame,
}: {
  sessionId: string;
  owner: string;
  frame: WatchFrame;
}) {
  const agent = useAgents().find((item) => item.id === sessionId);
  if (!agent)
    return frame({
      chat: null,
      body: (
        <Notice title="This chat is gone">
          It was deleted, or made private. Ask whoever sent the link.
        </Notice>
      ),
    });
  return frame({
    chat: { name: agent.name, owner },
    body: (
      <div className="flex min-h-0 flex-1 flex-col">
        <Chat sessionId={agent.id} canEdit={false} />
      </div>
    ),
  });
}

/** The standalone page's frame: the chat's name, whose machine, and the Watch badge. */
const pageFrame: WatchFrame = ({ chat, body }) =>
  chat ? (
    <main aria-label={`${chat.name}, watching`} className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-w-0 shrink-0 items-center gap-2 border-b px-4 py-2">
        <h1 className="min-w-0 truncate text-ui font-medium">{chat.name}</h1>
        <span className="min-w-0 truncate text-xs text-muted-foreground">On {chat.owner}</span>
        <Badge variant="secondary" aria-label="Your role: Watch">
          Watch
        </Badge>
      </header>
      {body}
    </main>
  ) : (
    body
  );

function TurnedOff() {
  return (
    <Notice title="This watch link was turned off">
      Ask whoever sent it for a new link, or to share the chat with you.
    </Notice>
  );
}

function Connecting({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 items-center justify-center gap-2 p-6 text-ui text-muted-foreground"
    >
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      {children}
    </div>
  );
}

function Notice({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const Heading = useContext(Embedded) ? "h3" : "h1";
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <Heading className="text-ui font-medium text-foreground">{title}</Heading>
      <p className="max-w-sm text-ui text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

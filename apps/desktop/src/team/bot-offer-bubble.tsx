import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  SUPERVISOR_BRIEFS_CAPABILITY,
  type AgentInfo,
  type SupervisorBrief,
} from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { Button } from "@/components/ui/button";
import { botOffer, closeOffer, offerClosed, offeredBot, type BotOffer } from "./bot-offer";
import { useBotRuntime, type BotMachine } from "./use-bot-runtime";

/** The chat's saved brief, read once per finished turn. Never starts a model. */
function useBrief(connection: DaemonConnection | null | undefined, agent: AgentInfo | undefined) {
  const [brief, setBrief] = useState<SupervisorBrief>();
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_BRIEFS_CAPABILITY);
  const id = agent?.status === "done" && agent.turnId ? agent.id : undefined;
  const turn = agent?.turnId;
  useEffect(() => {
    if (!connection || !supported || !id) return;
    let current = true;
    // The proposal is saved as the turn ends: asked a moment after, it is there.
    const timer = setTimeout(() => {
      void connection
        .requestSupervisor({ kind: "briefs", sessionIds: [id] }, crypto.randomUUID())
        .then(({ outcome }) => {
          if (current && outcome.status === "ok") setBrief(outcome.briefs?.[0]);
        })
        // Without it there is simply no offer.
        .catch(() => undefined);
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [connection, supported, id, turn]);
  return brief;
}

/**
 * The bubble over the bot button: one sentence about what the chat's agent proposed next, and one
 * button that makes a bot and sends it that job. Shown only while the person has no bot, an agent
 * is installed on this computer and they have not closed it before.
 */
export function BotOfferBubble({
  personal,
  connection,
  agent,
  project,
  user,
  taken,
  onHold,
  onCreated,
}: {
  personal: BotMachine;
  connection: DaemonConnection | null | undefined;
  /** The chat on screen. */
  agent: AgentInfo | undefined;
  project: string;
  user: string | null | undefined;
  taken: readonly string[];
  /** Kept on screen while it is creating or has failed, though the bot may exist by then. */
  onHold: (held: boolean) => void;
  onCreated: (botId: string) => void;
}) {
  const runtime = useBotRuntime(personal);
  const brief = useBrief(connection, agent);
  const [closed, setClosed] = useState(() => offerClosed(user));
  const [state, setState] = useState<{ step: "creating" | "failed"; name: string } | null>(null);
  // What was offered when Create bot was pressed: the chat may move on while the bot is made.
  const [taking, setTaking] = useState<BotOffer | null>(null);
  const made = useRef<{ id: string; send: (text: string) => Promise<void> } | null>(null);
  const offer = taking ?? botOffer(agent, brief, project);
  // The bubble is wider than the margin beside a centred composer. The composer stays at the foot
  // of the page, so the bubble rises to sit above it, over the chat, rather than cover Send.
  const bubble = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = bubble.current;
    const dock = node?.closest("[data-bot-dock]");
    const panel = dock?.parentElement;
    const launcher = dock?.querySelector("[data-bot-launcher]");
    if (!node || !panel || !launcher) return;
    const docks = [...panel.querySelectorAll<HTMLElement>(".agent-composer-dock")];
    const place = () => {
      const left = node.getBoundingClientRect().left;
      const foot = launcher.getBoundingClientRect().top;
      let lift = 0;
      for (const each of docks) {
        const form = each.querySelector(".agent-composer-form")?.getBoundingClientRect();
        if (!form?.width || form.right <= left) continue;
        // What the chat asks of the person (an approval, a sign-in) sits on the composer.
        const asks = each.closest(".agent-conversation")?.querySelector(".chat-prompts");
        const asking = asks?.getBoundingClientRect();
        const top = Math.min(
          each.getBoundingClientRect().top,
          asking?.height ? asking.top : Infinity,
        );
        lift = Math.max(lift, foot - top);
      }
      const value = lift > 0 ? lift + "px" : "";
      if (node.style.marginBottom !== value) node.style.marginBottom = value;
    };
    place();
    const observer = new ResizeObserver(place);
    for (const each of [panel, ...docks, ...panel.querySelectorAll(".chat-prompts")])
      observer.observe(each);
    return () => observer.disconnect();
  });
  if (closed || !offer || (!state && !runtime.ready)) return null;
  const create = async () => {
    const profile = offeredBot(taken);
    const name = state?.name ?? profile.name;
    setTaking(offer);
    setState({ step: "creating", name });
    onHold(true);
    try {
      // A retry after the bot was made only sends its job again.
      made.current ??= await runtime.start({ ...profile, name });
      await made.current.send(offer.job);
      onHold(false);
      onCreated(made.current.id);
    } catch {
      setState({ step: "failed", name });
    }
  };
  const close = () => {
    closeOffer(user);
    setClosed(true);
    onHold(false);
  };
  return (
    <div
      ref={bubble}
      data-bot-offer=""
      role={state?.step === "failed" ? "alert" : "status"}
      className="pointer-events-auto relative mb-ds-3 w-80 max-w-full animate-in rounded-ds-lg border border-border-default bg-surface-raised p-ds-3 text-ui text-fg-primary shadow-(--ds-shadow-floating) duration-(--ds-motion-duration-base) ease-ds-out fade-in-0 motion-reduce:animate-none"
    >
      {state?.step === "creating" ? (
        <p className="text-fg-secondary">Creating @{state.name}…</p>
      ) : (
        <div className="flex items-start gap-ds-2">
          <div className="grid min-w-0 flex-1 justify-items-start gap-ds-2">
            {state ? (
              <p className="text-status-danger">Could not make the bot.</p>
            ) : (
              <p className="wrap-anywhere">{offer.sentence}</p>
            )}
            <Button
              type="button"
              variant={state ? "secondary" : "default"}
              onClick={() => void create()}
            >
              {state ? "Try again" : "Create bot"}
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close offer"
            title="Don’t offer this again"
            onClick={close}
          >
            <X />
          </Button>
        </div>
      )}
      {/* Its tail points at the bot button under it. */}
      <span
        aria-hidden="true"
        className="absolute right-ds-8 -bottom-[5px] size-[9px] rotate-45 border-r border-b border-border-default bg-surface-raised"
      />
    </div>
  );
}

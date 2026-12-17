import { useContext, useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { AgentSettings } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { AgentModelPicker } from "@/agents/model-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBotRuntime } from "@/team/use-bot-runtime";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { cn } from "cn";
import { StepFrame, WaitingForMachine } from "./frame";
import { firstChatTarget, isUntouchedChat } from "./model";
import { AGENT_TEMPLATES, BOT_TEMPLATES, type StartOptionId } from "./start-options";
import { StartTabs } from "./start-tabs";

const FIRST_PROMPT =
  "Look around this project and tell me how it's organised, then suggest three things worth improving.";
const BOT_NAME = /^[a-z][a-z0-9_-]{0,30}$/;
const DEFAULT_SETTINGS: AgentSettings = { model: null, effort: null, mode: "default" };

/**
 * Fifth step: one way to start, chosen from tabs. A first request starts a chat in the new project;
 * a bot is made on the machine. Either ends setup on the chat it opened.
 */
export function FirstAgentStep({
  banner,
  onSelectProject,
  onNewChat,
  onStarted,
  onBotCreated,
  onFinish,
  onBack,
  onSkip,
}: {
  banner?: React.ReactNode;
  /** Shows the project, so its chat pane mounts and starts its agent. */
  onSelectProject: (projectId: string) => void;
  /** Opens a new chat tab in the project, when its open tab is not a fresh chat. */
  onNewChat: (projectId: string) => Promise<void>;
  onStarted: (projectId: string, tabId: string) => void;
  /** A bot was made; setup ends on its chat. */
  onBotCreated: (botId: string) => void;
  /** Ends setup without a first agent, when there is no project to start one in. */
  onFinish: () => void;
  onBack: () => void;
  onSkip: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const ready = connection?.state.status === "ready" ? connection : null;
  const agents = useAgents();
  const target = firstChatTarget(ready?.workspace);
  const agent = target?.sessionId
    ? agents.find((candidate) => candidate.id === target.sessionId)
    : undefined;
  const [text, setText] = useState(FIRST_PROMPT);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The project shows behind setup, so its chat starts; a used chat gets a fresh one beside it.
  const opened = useRef<string | null>(null);
  const revealed = useRef<string | null>(null);
  // Once the task is sent, its chat is no longer fresh; nothing replaces it on the way out.
  const sent = useRef(false);
  const projectId = target?.project.id;
  const selected = ready?.workspace?.selection?.projectId === projectId;
  // Not known yet, or still starting, counts as fresh: it is waited for, not replaced.
  const fresh =
    !target?.sessionId || !agent || isUntouchedChat(agent) || agent.status === "starting";
  useEffect(() => {
    if (!projectId || sent.current) return;
    // The daemon can already select this project while the app is showing another page.
    if (!selected || revealed.current !== projectId) {
      revealed.current = projectId;
      onSelectProject(projectId);
    } else if (target?.tab && !fresh && opened.current !== projectId) {
      opened.current = projectId;
      void onNewChat(projectId).catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not open a chat"),
      );
    }
  }, [projectId, selected, fresh, target?.tab, onSelectProject, onNewChat]);
  const usable = isUntouchedChat(agent);
  const start = async () => {
    if (!ready || !agent || !target?.tab) return;
    sent.current = true;
    setSending(true);
    setError(null);
    try {
      const result = await ready.requestAgent(
        { kind: "send", sessionId: agent.id, text: text.trim() },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      onStarted(target.project.id, target.tab.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the agent");
      sent.current = false;
      setSending(false);
    }
  };
  const configure = (model: string | null) => {
    if (!ready || !agent) return;
    void ready
      .requestAgent(
        {
          kind: "configure",
          sessionId: agent.id,
          settings: {
            ...(agent.settings ?? DEFAULT_SETTINGS),
            model,
            effort: null,
            serviceTier: null,
            features: {},
          },
          expectedRevision: agent.revision,
        },
        crypto.randomUUID(),
      )
      .then((result) => {
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not change the model"),
      );
  };
  const [tab, setTab] = useState<StartOptionId>("machine");
  const runtime = useBotRuntime(
    ready ? { workspace: ready.workspace ?? null, canEdit: true } : undefined,
    false,
  );
  const [bot, setBot] = useState<{ name: string; instructions: string }>({
    name: BOT_TEMPLATES[0].name,
    instructions: BOT_TEMPLATES[0].instructions,
  });
  const [creating, setCreating] = useState(false);
  const botName = bot.name.trim().toLowerCase();
  const createBot = async () => {
    setError(null);
    if (!BOT_NAME.test(botName)) {
      setError("A bot name starts with a letter and uses letters, numbers, - or _.");
      return;
    }
    if (runtime.bots.some((existing) => existing.personalBot.name === botName)) {
      setError(`You already have a bot called @${botName}.`);
      return;
    }
    setCreating(true);
    try {
      onBotCreated(
        await runtime.create({ name: botName, role: "", instructions: bot.instructions.trim() }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not make the bot");
      setCreating(false);
    }
  };
  const chooseTab = (id: StartOptionId) => {
    setTab(id);
    setError(null);
  };

  const composer = target ? (
    <>
      <div className="rounded-2xl border px-3.5 pt-3 pb-2.5 shadow-xs">
        <textarea
          aria-label="First request"
          value={text}
          rows={4}
          onChange={(event) => setText(event.target.value)}
          className="w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
        />
        <div className="mt-1.5 flex min-h-8 items-center gap-2">
          {agent && usable ? (
            <AgentModelPicker agent={agent} disabled={sending} onSelect={configure} />
          ) : (
            <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-ds-icon-xs animate-spin" aria-hidden="true" />
              Getting the agent ready…
            </span>
          )}
        </div>
      </div>
      <Templates
        label="Request templates"
        items={AGENT_TEMPLATES.map((idea) => ({ label: idea, active: text === idea }))}
        onPick={(index) => setText(AGENT_TEMPLATES[index] ?? text)}
      />
    </>
  ) : ready ? (
    <p className="rounded-xl border bg-muted/30 px-4 py-3.5 text-sm text-muted-foreground">
      Agents work inside a workspace. Go back to add one, or finish and add it later.
    </p>
  ) : (
    <WaitingForMachine />
  );

  const panels: Record<StartOptionId, React.ReactNode> = {
    machine: (
      <>
        {composer}
        {target && (
          <p className="mt-3 text-xs text-muted-foreground">
            Setup closes and the chat opens as soon as the agent starts.
          </p>
        )}
      </>
    ),
    bots: (
      <div className="grid gap-3">
        <label className="grid gap-1.5 text-xs font-medium">
          Bot name
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-muted-foreground"
            >
              @
            </span>
            <Input
              value={bot.name}
              onChange={(event) => setBot({ ...bot, name: event.target.value })}
              maxLength={31}
              autoCapitalize="none"
              spellCheck={false}
              className="pl-7"
            />
          </div>
        </label>
        <label className="grid gap-1.5 text-xs font-medium">
          Responsibilities
          <textarea
            value={bot.instructions}
            rows={4}
            maxLength={1800}
            onChange={(event) => setBot({ ...bot, instructions: event.target.value })}
            className="w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm leading-relaxed font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </label>
        <Templates
          label="Bot templates"
          items={BOT_TEMPLATES.map((template) => ({
            label: template.label,
            active: bot.instructions === template.instructions,
          }))}
          onPick={(index) => {
            const template = BOT_TEMPLATES[index];
            if (template) setBot({ name: template.name, instructions: template.instructions });
          }}
        />
        <p role="status" className="text-xs text-muted-foreground">
          {runtime.status ||
            `Runs on this machine with ${runtime.selected?.label ?? "your agent"}. Setup closes on its chat.`}
        </p>
      </div>
    ),
    channels: (
      <>
        {composer}
        {target && (
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Start a few chats like this one, then press + next to Channels to follow them in one
            feed.
          </p>
        )}
      </>
    ),
  };

  const primary =
    tab === "bots"
      ? {
          label: "Create bot",
          busy: creating,
          disabled: !runtime.ready || !botName || !bot.instructions.trim(),
          onClick: () => void createBot(),
        }
      : target
        ? {
            label: "Start agent",
            busy: sending,
            disabled: !usable || !text.trim(),
            onClick: () => void start(),
          }
        : { label: "Finish", onClick: onFinish };

  return (
    <StepFrame
      step={4}
      title="Start from a chat"
      description={
        target ? (
          <>
            Agents work in{" "}
            <span className="font-semibold text-foreground">{target.project.name}</span>. Pick a way
            to start; the others are a click away after setup.
          </>
        ) : (
          "Pick a way to start; the others are a click away after setup."
        )
      }
      banner={banner}
      primary={primary}
      onBack={onBack}
      onSkip={onSkip}
    >
      <StartTabs selected={tab} onSelect={chooseTab}>
        {panels[tab]}
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
      </StartTabs>
    </StepFrame>
  );
}

/** One-click starting points that fill the form; what they fill stays editable. */
function Templates({
  label,
  items,
  onPick,
}: {
  label: string;
  items: readonly { label: string; active: boolean }[];
  onPick: (index: number) => void;
}) {
  return (
    <div role="group" aria-label={label} className="mt-3 flex flex-wrap gap-1.5">
      {items.map((item, index) => (
        <Button
          key={item.label}
          variant="outline"
          size="sm"
          aria-pressed={item.active}
          className={cn("h-7 rounded-full px-2.5 text-xs", item.active && "bg-muted")}
          onClick={() => onPick(index)}
        >
          {item.label}
        </Button>
      ))}
    </div>
  );
}

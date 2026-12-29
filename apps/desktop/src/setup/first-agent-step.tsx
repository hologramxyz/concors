import { Field, fieldStack } from "@/components/ui/form-field";
import { useContext, useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { AgentSettings } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { AgentModelPicker } from "@/agents/model-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCreateChannel } from "@/team/use-create-channel";
import { BotPreview, ChannelPreview } from "./start-previews";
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
  const channel = useCreateChannel();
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
      <div className="rounded-(--ds-composer-radius) bg-(--ds-composer-bg) px-ds-4 pt-ds-3 pb-ds-2 [box-shadow:var(--ds-composer-edge)]">
        <textarea
          aria-label="First request"
          value={text}
          rows={4}
          onChange={(event) => setText(event.target.value)}
          className="w-full resize-none bg-transparent text-ui leading-[20px] outline-none"
        />
        <div className="mt-1.5 flex min-h-8 items-center gap-2">
          {agent && usable ? (
            <AgentModelPicker agent={agent} disabled={sending} onSelect={configure} />
          ) : (
            <span role="status" className="flex items-center gap-2 text-xs text-fg-secondary">
              <LoaderCircle className="size-ds-icon-xs animate-spin" aria-hidden="true" />
              Getting the agent ready…
            </span>
          )}
        </div>
      </div>
      <Templates
        label="Request templates"
        items={AGENT_TEMPLATES.map((idea) => ({
          label: idea.label,
          active: text === idea.text,
        }))}
        onPick={(index) => setText(AGENT_TEMPLATES[index]?.text ?? text)}
      />
    </>
  ) : ready ? (
    <p className="rounded-ds-lg bg-fill-control px-ds-4 py-ds-3 text-ui text-fg-secondary">
      Agents work inside a project. Go back to add one, or finish and add it later.
    </p>
  ) : (
    <WaitingForMachine />
  );

  const panels: Record<StartOptionId, React.ReactNode> = {
    machine: (
      <>
        {composer}
        {target && (
          <p className="mt-3 text-xs text-fg-secondary">
            Setup closes and the chat opens as soon as the agent starts.
          </p>
        )}
      </>
    ),
    bots: (
      <div className={fieldStack}>
        <div>
          <h3 className="text-base font-medium">Create a bot</h3>
          <p className="mt-ds-1 text-ui text-fg-secondary">
            Open your bot from the rail on the right.
          </p>
        </div>
        <Field label="Bot name">
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-fg-secondary"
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
        </Field>
        <Field label="Responsibilities">
          <Textarea
            value={bot.instructions}
            rows={4}
            maxLength={1800}
            onChange={(event) => setBot({ ...bot, instructions: event.target.value })}
            className="resize-none"
          />
        </Field>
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
        <p role="status" className="text-xs text-fg-secondary">
          {runtime.status ||
            `Runs on this machine with ${runtime.selected?.label ?? "your agent"}. Setup closes on its chat.`}
        </p>
      </div>
    ),
    channels: (
      <div className="space-y-ds-4">
        <ol aria-label="Channel setup" className="grid gap-ds-4">
          {[
            {
              title: "Create a channel",
              text: channel.personal
                ? "Give your private channel a name."
                : "Pick a name and choose who can join.",
            },
            channel.personal
              ? { title: "Add bots", text: "Choose your managed bots." }
              : { title: "Invite teammates", text: "Add people now or later." },
            { title: "Start a conversation", text: "Mention a bot when you need help." },
          ].map((item, index) => (
            <li key={item.title} className="flex gap-ds-3 text-ui">
              <span
                aria-hidden
                className="grid size-5 shrink-0 place-items-center rounded-ds-pill bg-fill-control text-xs"
              >
                {index + 1}
              </span>
              <div>
                <span className="font-medium">{item.title}</span>
                <p className="mt-ds-1 text-fg-secondary">{item.text}</p>
              </div>
            </li>
          ))}
        </ol>
        {!channel.available && (
          <p className="text-ui text-fg-secondary">
            Channel creation isn’t available in this workspace.
          </p>
        )}
        {channel.error && (
          <p role="alert" className="text-ui text-status-danger">
            {channel.error}
          </p>
        )}
      </div>
    ),
  };

  const primary =
    tab === "channels"
      ? channel.available
        ? {
            label: "Create channel",
            busy: channel.opening,
            onClick: () =>
              void channel.createChannel().then((opened) => {
                if (opened) onFinish();
              }),
          }
        : { label: "Finish", onClick: onFinish }
      : tab === "bots"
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
      title={
        tab === "channels"
          ? channel.personal
            ? "Chat with your bots"
            : "Bring your team together"
          : "Start from a chat"
      }
      description={
        tab !== "machine" ? null : target ? (
          <>
            Agents work in{" "}
            <span className="font-medium text-fg-primary">{target.project.name}</span>. Pick a way
            to start. You can use the others any time.
          </>
        ) : (
          "Pick a way to start. You can use the others any time."
        )
      }
      banner={banner}
      primary={primary}
      onBack={onBack}
      onSkip={onSkip}
    >
      <StartTabs
        selected={tab}
        onSelect={chooseTab}
        preview={
          tab === "bots" ? (
            <BotPreview name={botName || "Your bot"} instructions={bot.instructions} />
          ) : (
            <ChannelPreview personal={channel.personal} />
          )
        }
      >
        {panels[tab]}
        {error && (
          <p role="alert" className="mt-ds-3 text-ui text-status-danger">
            {error}
          </p>
        )}
      </StartTabs>
    </StepFrame>
  );
}

/**
 * One-click starting points that fill the form; what they fill stays editable. Two to a row, and an
 * odd last one takes its whole row, so none is left beside an empty place.
 */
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
    <div role="group" aria-label={label} className="mt-ds-3 grid grid-cols-2 gap-ds-2">
      {items.map((item, index) => (
        <Button
          key={item.label}
          variant="outline"
          size="sm"
          aria-pressed={item.active}
          className={cn("last:odd:col-span-2", item.active && "bg-fill-active")}
          onClick={() => onPick(index)}
        >
          {item.label}
        </Button>
      ))}
    </div>
  );
}

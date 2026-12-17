import type { MachineChat } from "./conversation";
import { Square } from "lucide-react";
import { useContext, useId, useRef, useLayoutEffect, useState, type RefObject } from "react";
import type { TeamView } from "@concors/api-client";
import {
  ArrowUp,
  ChevronRight,
  AtSign,
  Bold,
  Code,
  Italic,
  Link2,
  Mic,
  List,
  ListOrdered,
  Quote,
  SendHorizontal,
  Smile,
  SquareCode,
  Strikethrough,
} from "lucide-react";
import { cn } from "cn";
import { useDictation } from "@/agents/dictation";
import { DictationRecording } from "@/agents/dictation-recording";
import { appendDictation } from "@/agents/dictation-session";
import { ControlTooltip } from "@/agents/control-tooltip";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useCommand } from "@/shortcuts/context";
import { useShortcutLabels } from "@/shortcuts/preferences-context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Button } from "@/components/ui/button";
import { BotAvatar, PersonAvatar } from "./avatars";
import { EmojiPicker } from "./emoji-picker";
import { useTyping } from "./typing";
import { useTeam } from "./state";
import { addressedBots, money } from "./credits";
import { ModelPicker } from "./model-picker";

interface Candidate {
  kind: "bot" | "person";
  id: string;
  name: string;
  handle: string;
  detail: string;
  image?: string | null | undefined;
  appearance?: Record<string, unknown> | null;
}

function wrapSelection(
  input: HTMLTextAreaElement | null,
  draft: string,
  onDraft: (text: string) => void,
  before: string,
  after: string,
  placeholder: string,
) {
  const start = input?.selectionStart ?? draft.length;
  const end = input?.selectionEnd ?? draft.length;
  const selected = draft.slice(start, end) || placeholder;
  const next = draft.slice(0, start) + before + selected + after + draft.slice(end);
  onDraft(next);
  requestAnimationFrame(() => {
    if (!input) return;
    input.focus();
    const selStart = start + before.length;
    input.setSelectionRange(selStart, selStart + selected.length);
  });
}

function prefixLine(
  input: HTMLTextAreaElement | null,
  draft: string,
  onDraft: (text: string) => void,
  prefix: string,
) {
  const start = input?.selectionStart ?? draft.length;
  const lineStart = draft.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const next = draft.slice(0, lineStart) + prefix + draft.slice(lineStart);
  onDraft(next);
  requestAnimationFrame(() => {
    if (!input) return;
    input.focus();
    const pos = start + prefix.length;
    input.setSelectionRange(pos, pos);
  });
}

/**
 * Composer for team conversations:
 * - In channels, threads, and human DMs (`mode="slack"`): Slack-style composer with a toggleable
 *   `Aa` formatting bar, emoji picker, `@` autocomplete for both teammates and agents, and a clean
 *   paper-plane send button (no workspace dropdown clutter).
 * - In 1-on-1 agent DMs (`mode="agent"`): minimal Grok-style composer with just the model picker
 *   and send button.
 */
export function TeamComposer({
  local,
  teamId,
  threadId,
  input,
  mode = "slack",
  compact = false,
  room,
  view,
  user,
  model,
  onModel,
  draft,
  onDraft,
  pending,
  onSend,
  onEditLast,
  placeholder,
}: {
  teamId: string;
  threadId: string | null;
  input: RefObject<HTMLTextAreaElement | null>;
  local?: Pick<MachineChat, "disabled" | "model" | "stop"> | undefined;
  mode?: "slack" | "agent";
  compact?: boolean;
  room: TeamView["rooms"][number];
  view: TeamView;
  user: string | null;
  model?: string | undefined;
  onModel?: ((model: string) => Promise<void>) | undefined;
  draft: string;
  onDraft: (text: string) => void;
  pending: boolean;
  onSend: (alternate?: boolean) => void;
  onEditLast?: () => void;
  placeholder: string;
}) {
  const { home, openUsage } = useTeam();
  const balanceId = useId();
  const count = local ? 0 : addressedBots(draft, room, view);
  const balance = home.data?.micros;
  const hold = count * (home.data?.turnReserve ?? 0);
  const short = balance !== undefined && balance < hold;
  const typing = useTyping(teamId, room.id, threadId, mode === "slack");
  useLayoutEffect(() => {
    if (pending || !draft) typing?.stop();
  }, [pending, draft, typing]);
  const connection = useContext(TerminalConnectionContext);
  const connected = connection?.state.status === "ready";
  const mobile = useContext(CompactLayoutContext);
  const shortcut = useShortcutLabels()("start-dictation");
  const base = useRef("");
  const recording = useRef(false);
  const [help, setHelp] = useState(false);
  const dictation = useDictation(
    {
      onTranscript: (words) => onDraft(appendDictation(base.current, words)),
      onCancel: () => onDraft(base.current),
      onFinish: (words, action) => {
        const message = appendDictation(base.current, words);
        onDraft(message);
        if (action === "send" && connected && message.length <= 4000) onSend();
      },
    },
    true,
    connected,
    connection,
  );
  const unavailable =
    dictation.preparing ??
    (!connected
      ? "Connect to your machine to dictate."
      : !dictation.supported || (mobile && !navigator.mediaDevices?.getUserMedia)
        ? mobile
          ? "Use the microphone on your phone’s keyboard to dictate."
          : "Dictation is unavailable in this browser."
        : null);
  const start = () => {
    if (unavailable) {
      setHelp(true);
      input.current?.focus();
      return;
    }
    base.current = draft;
    dictation.start();
  };
  const canRecord = !pending && draft.length < 4000 && !dictation.active;
  useCommand(
    "start-dictation",
    canRecord && !unavailable,
    start,
    () => input.current === document.activeElement,
  );
  useLayoutEffect(() => {
    const field = input.current;
    if (recording.current && field && document.activeElement === document.body) {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      field.scrollTo(0, field.scrollHeight);
    }
    recording.current = dictation.active;
  }, [dictation.active, input]);
  // A suggested or reused prompt can span several lines without an input event.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.setProperty("height", "auto");
    field.style.setProperty("height", Math.min(field.scrollHeight, 200) + "px");
  }, [draft, input, dictation.active]);
  const [caret, setCaret] = useState(0);
  const pendingCaret = useRef<{ text: string; position: number } | null>(null);
  // A frame callback can run after the next keystrokes and move them into the middle of a word.
  // Restore the caret as soon as React commits the inserted mention or emoji.
  useLayoutEffect(() => {
    const selection = pendingCaret.current;
    pendingCaret.current = null;
    if (selection?.text !== draft) return;
    input.current?.focus();
    input.current?.setSelectionRange(selection.position, selection.position);
  });
  const insertAt = (next: string, position: number) => {
    pendingCaret.current = { text: next, position };
    setCaret(position);
    onDraft(next);
  };
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [showFormat, setShowFormat] = useState(false);

  const roomMembers = view.members.filter(
    (m) => (room.kind === "channel" && room.visibility === "public") || room.people.includes(m.id),
  );
  const candidates: Candidate[] = [
    ...roomMembers
      .filter((m) => m.id !== user)
      .map((m) => ({
        kind: "person" as const,
        id: m.id,
        name: m.name,
        handle: (m.name.trim().split(/\s+/)[0] ?? m.name).toLowerCase(),
        detail: "Teammate",
        image: m.image,
      })),
    ...view.bots
      .filter((b) => room.bots.includes(b.id))
      .map((b) => ({
        kind: "bot" as const,
        id: b.id,
        name: b.name,
        handle: roomMembers.some((m) => m.name.trim().split(/\s+/)[0]?.toLowerCase() === b.name)
          ? "bot:" + b.name
          : b.name,
        detail: b.role || b.instructions,
        appearance: b.appearance,
      })),
  ];

  const match = /(^|\s)@([\w-]*)$/.exec(draft.slice(0, caret));
  const query = match && dismissed !== draft ? (match[2] ?? "").toLowerCase() : null;
  const options =
    query === null
      ? []
      : candidates
          .filter(
            (c) => c.name.toLowerCase().includes(query) || c.handle.toLowerCase().startsWith(query),
          )
          .slice(0, 8);

  const choose = (c: Candidate) => {
    const tag = c.kind === "bot" ? c.handle : (c.name.trim().split(/\s+/)[0] ?? c.name);
    const before = draft.slice(0, caret).replace(/@([\w-]*)$/, "@" + tag + " ");
    const next = before + draft.slice(caret);
    insertAt(next, before.length);
    setDismissed(next);
  };

  const insertText = (snippet: string) => {
    const start = input.current?.selectionStart ?? draft.length;
    const end = input.current?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + snippet + draft.slice(end);
    insertAt(next, start + snippet.length);
  };

  const sync = () => setCaret(input.current?.selectionStart ?? draft.length);
  const canSend = !local?.disabled && !short && !!draft.trim() && draft.length <= 4000 && !pending;
  const microphone = (
    <ControlTooltip
      text={unavailable ?? "Dictate a message"}
      shortcut={!mobile && shortcut !== "Unassigned" ? shortcut : undefined}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-fg-secondary"
        aria-label="Start dictation"
        disabled={!canRecord || (!mobile && !!unavailable)}
        onClick={start}
      >
        <Mic className="size-ds-icon-md" />
      </Button>
    </ControlTooltip>
  );
  // What the bots' replies can draw on, before the microphone: the whole group opens Usage.
  const usage = hold > 0 && balance !== undefined && (
    <button
      type="button"
      aria-label="View bot usage"
      aria-describedby={balanceId}
      onClick={openUsage}
      className="mobile-tap-target flex h-(--ds-size-control) min-w-0 items-center gap-ds-1 rounded-ds-pill px-ds-2 text-xs text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) outline-none hover:bg-fill-hover hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
    >
      <span
        id={balanceId}
        role="status"
        className={cn("min-w-0 truncate", short && "font-medium text-status-danger")}
      >
        <span className="mr-ds-1">{money(balance)} available</span>{" "}
        <span>
          {money(hold)} {short ? "required" : "hold"}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="size-ds-icon-xs shrink-0" />
    </button>
  );
  if (dictation.active)
    return (
      <div
        className={cn(
          "rounded-(--ds-composer-radius) border border-border-default bg-(--ds-composer-bg)",
          mobile ? "px-ds-3 py-ds-2" : "p-[calc(var(--ds-composer-padding)-1px)]",
        )}
      >
        <DictationRecording
          state={dictation}
          onStop={dictation.stop}
          onCancel={dictation.cancel}
          canSend={connected && !pending && !short}
          queued={false}
          levels={!mobile}
        />
      </div>
    );
  const notice =
    dictation.error ??
    (draft.length > 4000
      ? "Shorten your message to 4,000 characters before sending."
      : help && unavailable);

  // Tool buttons as the design system's composer draws them: 28px, round, secondary text.
  const fmtBtn =
    "inline-flex size-[28px] items-center justify-center rounded-ds-pill text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-hover hover:text-fg-primary outline-none focus-visible:ring-1 focus-visible:ring-focus";

  return (
    <form
      data-team-composer=""
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      // The design system's composer shell: the raised surface, 24px corners and one faint edge,
      // with no shadow and no focus edge (the caret shows focus).
      // Inside, 16 to what is seen on every side, 8 between the text and the tools' icons.
      className={cn(
        "relative rounded-(--ds-composer-radius) border border-border-default bg-(--ds-composer-bg)",
        !mobile && "flex flex-col ds-composer-pad",
      )}
    >
      {notice && (
        <p
          role="alert"
          className={cn("text-xs text-fg-secondary", mobile ? "px-ds-3 pt-ds-2" : "mb-ds-2")}
        >
          {notice}
        </p>
      )}
      {options.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention"
          className="absolute bottom-full left-0 z-30 mb-ds-2 max-h-[min(40dvh,24rem)] w-80 max-w-full overflow-y-auto rounded-ds-lg ds-glass p-ds-1"
        >
          {options.map((c, i) => (
            <button
              key={c.kind + c.id}
              type="button"
              role="option"
              aria-selected={i === Math.min(active, options.length - 1)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(c)}
              className={cn(
                "flex min-h-(--ds-size-menu-item) w-full items-center gap-ds-2 rounded-ds-sm px-ds-2 py-[6px] text-left text-sm leading-[20px]",
                i === Math.min(active, options.length - 1) && "bg-accent",
              )}
            >
              {c.kind === "bot" ? (
                <BotAvatar name={c.name} appearance={c.appearance} size={20} />
              ) : (
                <PersonAvatar id={c.id} name={c.name} image={c.image} size={20} />
              )}
              <span className="min-w-0 truncate font-medium">
                {c.kind === "bot" ? "@" + c.handle : c.name}
              </span>
              <span className="min-w-0 flex-1 truncate text-xs text-fg-secondary">{c.detail}</span>
            </button>
          ))}
        </div>
      )}

      {mode === "slack" && showFormat && (
        <div
          role="toolbar"
          aria-label="Formatting"
          className={cn(
            "flex flex-wrap items-center gap-0.5",
            // The first icon lines up with the text under it.
            mobile ? "px-ds-2 py-ds-1" : "mb-[2px] -ml-ds-2",
          )}
        >
          <button
            type="button"
            className={fmtBtn}
            title="Bold"
            aria-label="Bold"
            onClick={() => wrapSelection(input.current, draft, onDraft, "**", "**", "bold")}
          >
            <Bold className="size-ds-icon-md" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Italic"
            aria-label="Italic"
            onClick={() => wrapSelection(input.current, draft, onDraft, "*", "*", "italic")}
          >
            <Italic className="size-ds-icon-md" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Strikethrough"
            aria-label="Strikethrough"
            onClick={() => wrapSelection(input.current, draft, onDraft, "~~", "~~", "strike")}
          >
            <Strikethrough className="size-ds-icon-md" />
          </button>
          <span className="mx-ds-1 h-4 w-px" aria-hidden="true" />
          <button
            type="button"
            className={fmtBtn}
            title="Link"
            aria-label="Link"
            onClick={() => wrapSelection(input.current, draft, onDraft, "[", "](https://)", "link")}
          >
            <Link2 className="size-ds-icon-md" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Numbered list"
            aria-label="Numbered list"
            onClick={() => prefixLine(input.current, draft, onDraft, "1. ")}
          >
            <ListOrdered className="size-ds-icon-md" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Bulleted list"
            aria-label="Bulleted list"
            onClick={() => prefixLine(input.current, draft, onDraft, "- ")}
          >
            <List className="size-ds-icon-md" />
          </button>
          <span className="mx-ds-1 h-4 w-px" aria-hidden="true" />
          <button
            type="button"
            className={fmtBtn}
            title="Blockquote"
            aria-label="Blockquote"
            onClick={() => prefixLine(input.current, draft, onDraft, "> ")}
          >
            <Quote className="size-ds-icon-md" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Inline code"
            aria-label="Inline code"
            onClick={() => wrapSelection(input.current, draft, onDraft, "`", "`", "code")}
          >
            <Code className="size-ds-icon-md" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Code block"
            aria-label="Code block"
            onClick={() => wrapSelection(input.current, draft, onDraft, "```\n", "\n```", "code")}
          >
            <SquareCode className="size-ds-icon-md" />
          </button>
        </div>
      )}

      <textarea
        data-agent-composer=""
        ref={input}
        aria-label={compact ? "Thread reply" : "Message"}
        rows={1}
        maxLength={4000}
        value={draft}
        placeholder={placeholder}
        onBlur={() => typing?.stop()}
        onChange={(e) => {
          typing?.edit(e.target.value);
          dictation.dismissError();
          setHelp(false);
          onDraft(e.target.value);
          setCaret(e.target.selectionStart);
          setActive(0);
        }}
        onSelect={sync}
        onClick={sync}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowUp" && !draft && !e.shiftKey && onEditLast) {
            e.preventDefault();
            onEditLast();
            return;
          }
          if (
            (e.metaKey || e.ctrlKey) &&
            !e.altKey &&
            mode === "slack" &&
            ["b", "i"].includes(e.key.toLowerCase())
          ) {
            e.preventDefault();
            const bold = e.key.toLowerCase() === "b",
              marker = bold ? "**" : "*";
            wrapSelection(input.current, draft, onDraft, marker, marker, bold ? "bold" : "italic");
            return;
          }
          if (options.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive(
                (a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length,
              );
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              const option = options[Math.min(active, options.length - 1)];
              if (option) choose(option);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setDismissed(draft);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend(!mobile && (e.metaKey || e.ctrlKey));
          }
        }}
        className={cn(
          "block max-h-[200px] w-full resize-none bg-transparent text-ui leading-[20px] outline-none placeholder:text-fg-tertiary",
          !mobile
            ? "ds-composer-text"
            : compact
              ? "min-h-[42px] px-3.5 pt-2.5 pb-1"
              : "min-h-[48px] px-4 pt-3 pb-1.5",
        )}
      />

      {mode === "agent" ? (
        <div
          className={cn(
            "flex items-center gap-ds-1",
            mobile ? "px-ds-2 pb-ds-2" : "ds-composer-tools",
          )}
        >
          {local?.model}
          {model && onModel && (
            <ModelPicker label="Bot model" placement="composer" model={model} onSelect={onModel} />
          )}
          <span className="flex-1" />
          {usage}
          {microphone}
          {local?.stop && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Stop response"
              onClick={local.stop}
            >
              <Square className="fill-current" />
            </Button>
          )}
          <Button
            type="submit"
            size="icon"
            aria-label={compact ? "Send reply" : "Send message"}
            disabled={!canSend}
          >
            <ArrowUp className="size-ds-icon-md" />
          </Button>
        </div>
      ) : (
        <div
          className={cn(
            "flex items-center gap-0.5",
            mobile ? "px-ds-2 pb-ds-2" : "ds-composer-tools -ml-[7px]!",
          )}
        >
          <button
            type="button"
            aria-label="Toggle formatting"
            aria-pressed={showFormat}
            title="Formatting"
            onClick={() => setShowFormat((v) => !v)}
            className={cn(
              fmtBtn,
              "w-auto px-ds-2 text-xs font-medium",
              // Selected while the row shows. Its fill hangs over the composer's padding, as any
              // ghost button's does, so its letters keep the even left edge.
              showFormat && "bg-fill-active text-fg-primary hover:bg-fill-active",
            )}
          >
            Aa
          </button>
          <button
            type="button"
            className={fmtBtn}
            aria-label="Insert emoji"
            title="Emoji"
            onClick={() => setPicking(true)}
          >
            <Smile className="size-ds-icon-md" />
          </button>
          {picking && <EmojiPicker select={insertText} close={() => setPicking(false)} />}
          <button
            type="button"
            className={fmtBtn}
            aria-label="Mention someone"
            title="Mention"
            onClick={() => {
              const next = draft + (draft && !draft.endsWith(" ") ? " @" : "@");
              insertAt(next, next.length);
              setDismissed(null);
            }}
          >
            <AtSign className="size-ds-icon-md" />
          </button>
          <span className="flex-1" />
          {usage}
          {microphone}
          <button
            type="submit"
            aria-label={compact ? "Send reply" : "Send message"}
            disabled={!canSend}
            className={cn(
              "inline-flex size-[28px] items-center justify-center rounded-ds-pill transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:ring-1 focus-visible:ring-focus",
              canSend
                ? "bg-action text-on-action hover:bg-action-hover active:bg-action-pressed"
                : "bg-surface-disabled text-fg-disabled",
            )}
          >
            <SendHorizontal className="size-ds-icon-md" />
          </button>
        </div>
      )}
    </form>
  );
}

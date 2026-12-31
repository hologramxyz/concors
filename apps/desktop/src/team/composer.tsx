import { AttachedChat, AttachChat, type ChatAttachment } from "./share-controls";
import type { MachineChat } from "./conversation";
import {
  useCallback,
  useContext,
  useId,
  useRef,
  useLayoutEffect,
  useState,
  type RefObject,
} from "react";
import { duration, move, moveCurve } from "@/lib/motion";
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
import { HIDE_NATIVE_SCROLLBAR, OverlayScrollbar } from "@/agents/overlay-scrollbar";
import { SendOrStop } from "@/agents/send-or-stop";
import { WHOLE_DISC } from "@/agents/stop-button";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useCommand } from "@/shortcuts/context";
import { useShortcutLabels } from "@/shortcuts/preferences-context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Button } from "@/components/ui/button";
import { EmojiPicker } from "./emoji-picker";
import { useTyping } from "./typing";
import { useTeam } from "./state";
import { addressedBots, money } from "./credits";
import { ModelPicker } from "./model-picker";
import { mentionCandidates, useMentions } from "./mentions";
import type { Rgb } from "./attention-colour";
import { sendVars } from "./send-colour";

/** As tall as the field grows with its draft (its max-h class); a longer draft scrolls. */
const FIELD_MAX = 200;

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
  tint,
  attachment,
  teamId,
  threadId,
  input,
  mode = "slack",
  compact = false,
  docked = false,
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
  attachment?: ChatAttachment | undefined;
  teamId: string;
  threadId: string | null;
  input: RefObject<HTMLTextAreaElement | null>;
  local?: Pick<MachineChat, "disabled" | "model" | "running" | "stop"> | undefined;
  /** The colour of the one bot this chat is with, for Send; none where there is no such bot. */
  tint?: Rgb | null | undefined;
  mode?: "slack" | "agent";
  compact?: boolean;
  docked?: boolean;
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
  const count = local || attachment?.selected ? 0 : addressedBots(draft, room, view);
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
  // In a bot chat a line more or less eases the field's height (`base`, the move curve), so the
  // conversation above, which keeps its last line in view as the composer grows (glide-end.ts),
  // glides with it rather than moving a line at once. Elsewhere it simply fits.
  const sized = useRef<{ height: number; stop?: (() => void) | undefined } | null>(null);
  // While the field eases to a new line its text is taller than it for a few frames, which is not
  // scrolling: only a draft longer than the field can ever be gets a scrollbar.
  const [scrolls, setScrolls] = useState(false);
  const fit = useCallback(() => {
    const field = input.current;
    if (!field) return;
    const held = field.style.height;
    const from = field.getBoundingClientRect().height;
    field.style.setProperty("height", "auto");
    const to = Math.min(field.scrollHeight, FIELD_MAX);
    setScrolls(field.scrollHeight > FIELD_MAX);
    const before = sized.current;
    // Typing on the same line: a move already on its way there carries on as it was.
    if (before?.stop && before.height === to) {
      field.style.setProperty("height", held);
      return;
    }
    before?.stop?.();
    field.style.setProperty("height", to + "px");
    sized.current = { height: to };
    if (mode !== "agent" || !before || Math.abs(to - from) < 1) return;
    const top = field.scrollTop;
    const moving = { height: to, stop: undefined as (() => void) | undefined };
    sized.current = moving;
    moving.stop = move(
      duration("base"),
      (progress) => {
        field.style.setProperty("height", Math.round(from + (to - from) * progress) + "px");
        field.scrollTop = top;
      },
      () => {
        moving.stop = undefined;
      },
      moveCurve,
    );
  }, [input, mode]);
  useLayoutEffect(fit, [draft, dictation.active, fit]);
  // A docked bot's field shares its line with the actions, so Stop sliding in beside Send can wrap
  // its words onto another line, and leaving can bring them back.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || !docked || mode !== "agent") return;
    let width = field.clientWidth;
    const resized = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      fit();
    });
    resized.observe(field);
    return () => resized.disconnect();
  }, [input, docked, mode, dictation.active, fit]);
  const roomMembers = view.members.filter(
    (m) => (room.kind === "channel" && room.visibility === "public") || room.people.includes(m.id),
  );
  const mentions = useMentions({
    draft,
    onDraft,
    input,
    candidates: mentionCandidates(
      roomMembers,
      view.bots.filter((b) => room.bots.includes(b.id)),
      user,
    ),
  });
  const { insertAt, sync } = mentions;
  const [picking, setPicking] = useState(false);
  const [showFormat, setShowFormat] = useState(false);

  const insertText = (snippet: string) => {
    const start = input.current?.selectionStart ?? draft.length;
    const end = input.current?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + snippet + draft.slice(end);
    insertAt(next, start + snippet.length);
  };

  const canSend =
    !local?.disabled &&
    !short &&
    !pending &&
    (attachment?.selected ? draft.length <= 2000 : !!draft.trim() && draft.length <= 4000);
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
  // Only when the credits fall short of what the replies need: the whole group opens Usage.
  const usage = short && balance !== undefined && (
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
        className="min-w-0 truncate font-medium text-status-danger"
      >
        <span className="mr-ds-1">{money(balance)} available</span>{" "}
        <span>{money(hold)} required</span>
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
    (attachment?.selected && draft.length > 2000
      ? "Shorten your note to 2,000 characters."
      : draft.length > 4000
        ? "Shorten your message to 4,000 characters before sending."
        : help && unavailable);

  // Tool buttons as the design system's composer draws them: 28px, round, secondary text.
  const fmtBtn =
    "inline-flex size-[28px] items-center justify-center rounded-ds-pill text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-hover hover:text-fg-primary outline-none focus-visible:ring-1 focus-visible:ring-focus";

  const picker =
    local?.model ??
    (model !== undefined && onModel && (
      <ModelPicker label="Bot model" placement="composer" model={model} onSelect={onModel} />
    ));
  // A docked bot gets one line for the message and actions, with the model above it.
  const inline = docked && mode === "agent";
  const form = (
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
        inline
          ? "grid grid-cols-[minmax(0,1fr)_auto] items-end gap-ds-2 py-ds-2 pr-ds-2 pl-ds-4"
          : !mobile && "flex flex-col ds-composer-pad",
      )}
    >
      {notice && (
        <p
          role="alert"
          className={cn(
            "text-xs text-fg-secondary",
            inline ? "col-span-full" : mobile ? "px-ds-3 pt-ds-2" : "mb-ds-2",
          )}
        >
          {notice}
        </p>
      )}
      {mentions.menu}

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

      {attachment?.selected && (
        <AttachedChat
          chat={attachment.selected}
          disabled={pending}
          remove={() => attachment.choose(undefined)}
        />
      )}
      {/* Its scrollbar is drawn in the 8 past the text (a phone's is in the field's own padding), so
          it takes none of the text's width and covers none of it. */}
      <div className={cn("relative", !mobile && "-mr-ds-2 pr-ds-2")}>
        <textarea
          data-agent-composer=""
          ref={input}
          aria-label={compact ? "Thread reply" : "Message"}
          rows={1}
          maxLength={4000}
          value={draft}
          placeholder={attachment?.selected ? "Add an optional note…" : placeholder}
          onBlur={() => typing?.stop()}
          onChange={(e) => {
            typing?.edit(e.target.value);
            dictation.dismissError();
            setHelp(false);
            onDraft(e.target.value);
            mentions.changed(e.target.selectionStart);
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
              wrapSelection(
                input.current,
                draft,
                onDraft,
                marker,
                marker,
                bold ? "bold" : "italic",
              );
              return;
            }
            if (mentions.keyDown(e)) return;
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend(!mobile && (e.metaKey || e.ctrlKey));
            }
          }}
          className={cn(
            HIDE_NATIVE_SCROLLBAR,
            "block max-h-[200px] w-full resize-none bg-transparent text-ui leading-[20px] outline-none placeholder:text-fg-tertiary",
            inline
              ? "py-ds-1"
              : !mobile
                ? "ds-composer-text"
                : compact
                  ? "min-h-[42px] px-3.5 pt-2.5 pb-1"
                  : "min-h-[48px] px-4 pt-3 pb-1.5",
          )}
        />
        {scrolls && <OverlayScrollbar target={input} />}
      </div>

      {mode === "agent" ? (
        <div
          className={cn(
            "flex items-center gap-ds-1",
            !inline && (mobile ? "px-ds-2 pb-ds-2" : "ds-composer-tools"),
          )}
        >
          {!inline && picker}
          {!inline && <span className="flex-1" />}
          {!inline && usage}
          {microphone}
          <SendOrStop
            running={!!local?.running}
            empty={!draft.trim() && !attachment?.selected}
            stop={{
              label: "Stop response",
              disabled: !local?.stop,
              waiting: !local?.disabled,
              onStop: () => local?.stop?.(),
            }}
            field={mobile ? undefined : input}
          >
            <Button
              type="submit"
              size="icon"
              aria-label={compact ? "Send reply" : "Send message"}
              disabled={!canSend}
              data-bot-send={tint ? "" : undefined}
              style={tint ? sendVars(tint) : undefined}
              // On its way, it keeps its fill until Stop takes its place, rather than blinking grey.
              className={cn(
                WHOLE_DISC,
                local && pending && "disabled:bg-action disabled:text-on-action",
              )}
            >
              <ArrowUp className="size-ds-icon-md" />
            </Button>
          </SendOrStop>
        </div>
      ) : (
        <div
          className={cn(
            "flex items-center gap-0.5",
            mobile ? "px-ds-2 pb-ds-2" : "ds-composer-tools -ml-[7px]!",
          )}
        >
          {attachment && (
            <AttachChat
              attachment={attachment}
              disabled={pending}
              focus={() => input.current?.focus()}
            />
          )}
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
            onClick={mentions.start}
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
  if (!inline) return form;
  return (
    <>
      {(picker || usage) && (
        <div className="mb-ds-2 flex min-w-0 items-center gap-ds-2">
          {picker}
          {usage}
        </div>
      )}
      {form}
    </>
  );
}

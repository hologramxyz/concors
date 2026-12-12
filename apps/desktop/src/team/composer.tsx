import { useContext, useRef, useLayoutEffect, useState, type RefObject } from "react";
import type { TeamView } from "@concors/api-client";
import {
  ArrowUp,
  AtSign,
  Bold,
  Check,
  ChevronDown,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BotAvatar, PersonAvatar } from "./avatars";
import { EmojiPicker } from "./emoji-picker";
import { useTyping } from "./typing";
import { ModelLogo } from "./model-logo";
import { shortModelName } from "./state";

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
  teamId,
  threadId,
  input,
  mode = "slack",
  compact = false,
  room,
  view,
  user,
  model,
  models,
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
  mode?: "slack" | "agent";
  compact?: boolean;
  room: TeamView["rooms"][number];
  view: TeamView;
  user: string | null;
  model?: string | undefined;
  models?: string[] | undefined;
  onModel?: ((model: string) => void) | undefined;
  draft: string;
  onDraft: (text: string) => void;
  pending: boolean;
  onSend: () => void;
  onEditLast?: () => void;
  placeholder: string;
}) {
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
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [showFormat, setShowFormat] = useState(mode === "slack" && !compact);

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
        detail: b.instructions,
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
    onDraft(next);
    setDismissed(next);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(before.length, before.length);
      setCaret(before.length);
    });
  };

  const insertText = (snippet: string) => {
    const start = input.current?.selectionStart ?? draft.length;
    const end = input.current?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + snippet + draft.slice(end);
    onDraft(next);
    requestAnimationFrame(() => {
      input.current?.focus();
      const pos = start + snippet.length;
      input.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const sync = () => setCaret(input.current?.selectionStart ?? draft.length);
  const canSend = !!draft.trim() && draft.length <= 4000 && !pending;
  const microphone = (
    <ControlTooltip
      text={unavailable ?? "Dictate a message"}
      shortcut={!mobile && shortcut !== "Unassigned" ? shortcut : undefined}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="rounded-full text-muted-foreground"
        aria-label="Start dictation"
        disabled={!canRecord || (!mobile && !!unavailable)}
        onClick={start}
      >
        <Mic className="size-4" />
      </Button>
    </ControlTooltip>
  );
  if (dictation.active)
    return (
      <div className="rounded-2xl border bg-card px-3 py-2 shadow-sm">
        <DictationRecording
          state={dictation}
          onStop={dictation.stop}
          onCancel={dictation.cancel}
          canSend={connected && !pending}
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

  const fmtBtn =
    "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      className={cn(
        "relative border bg-card transition-colors focus-within:border-muted-foreground/40",
        mode === "agent" ? "rounded-2xl shadow-sm" : "rounded-xl shadow-xs",
      )}
    >
      {notice && (
        <p role="alert" className="px-3 pt-2 text-xs text-muted-foreground">
          {notice}
        </p>
      )}
      {options.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention"
          className="absolute bottom-full left-0 z-30 mb-2 w-80 rounded-xl border bg-popover p-1 shadow-lg"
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
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-ui",
                i === Math.min(active, options.length - 1) && "bg-muted",
              )}
            >
              {c.kind === "bot" ? (
                <BotAvatar name={c.name} appearance={c.appearance} size={20} />
              ) : (
                <PersonAvatar id={c.id} name={c.name} image={c.image} size={20} />
              )}
              <span className="font-medium">{c.kind === "bot" ? "@" + c.handle : c.name}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {c.detail}
              </span>
            </button>
          ))}
        </div>
      )}

      {mode === "slack" && showFormat && (
        <div
          role="toolbar"
          aria-label="Formatting"
          className="flex flex-wrap items-center gap-0.5 border-b border-border/60 px-2 py-1"
        >
          <button
            type="button"
            className={fmtBtn}
            title="Bold"
            aria-label="Bold"
            onClick={() => wrapSelection(input.current, draft, onDraft, "**", "**", "bold")}
          >
            <Bold className="size-3.5" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Italic"
            aria-label="Italic"
            onClick={() => wrapSelection(input.current, draft, onDraft, "*", "*", "italic")}
          >
            <Italic className="size-3.5" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Strikethrough"
            aria-label="Strikethrough"
            onClick={() => wrapSelection(input.current, draft, onDraft, "~~", "~~", "strike")}
          >
            <Strikethrough className="size-3.5" />
          </button>
          <span className="mx-1 h-4 w-px bg-border/70" aria-hidden="true" />
          <button
            type="button"
            className={fmtBtn}
            title="Link"
            aria-label="Link"
            onClick={() => wrapSelection(input.current, draft, onDraft, "[", "](https://)", "link")}
          >
            <Link2 className="size-3.5" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Numbered list"
            aria-label="Numbered list"
            onClick={() => prefixLine(input.current, draft, onDraft, "1. ")}
          >
            <ListOrdered className="size-3.5" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Bulleted list"
            aria-label="Bulleted list"
            onClick={() => prefixLine(input.current, draft, onDraft, "- ")}
          >
            <List className="size-3.5" />
          </button>
          <span className="mx-1 h-4 w-px bg-border/70" aria-hidden="true" />
          <button
            type="button"
            className={fmtBtn}
            title="Blockquote"
            aria-label="Blockquote"
            onClick={() => prefixLine(input.current, draft, onDraft, "> ")}
          >
            <Quote className="size-3.5" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Inline code"
            aria-label="Inline code"
            onClick={() => wrapSelection(input.current, draft, onDraft, "`", "`", "code")}
          >
            <Code className="size-3.5" />
          </button>
          <button
            type="button"
            className={fmtBtn}
            title="Code block"
            aria-label="Code block"
            onClick={() => wrapSelection(input.current, draft, onDraft, "```\n", "\n```", "code")}
          >
            <SquareCode className="size-3.5" />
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
            onSend();
          }
        }}
        className={cn(
          "block max-h-[200px] w-full resize-none bg-transparent text-[14.5px] outline-none placeholder:text-muted-foreground",
          compact ? "min-h-[42px] px-3.5 pt-2.5 pb-1" : "min-h-[48px] px-4 pt-3 pb-1.5",
        )}
      />

      {mode === "agent" ? (
        <div className="flex items-center gap-1.5 px-2.5 pb-2.5">
          {model && models && models.length > 0 && onModel && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Bot model"
                  className="h-7 max-w-56 gap-1.5 rounded-full px-2.5 text-muted-foreground hover:text-foreground"
                >
                  <ModelLogo model={model} size={14} />
                  <span className="truncate font-mono text-xs">{shortModelName(model)}</span>
                  <ChevronDown className="size-3 shrink-0 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  Model for this bot
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {models.map((m) => (
                  <DropdownMenuItem key={m} onSelect={() => onModel(m)} className="gap-2">
                    <ModelLogo model={m} size={14} />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">
                      {shortModelName(m)}
                    </span>
                    <Check className={cn("size-3.5 shrink-0", m !== model && "invisible")} />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="flex-1" />
          {microphone}
          <Button
            type="submit"
            size="icon-sm"
            aria-label={compact ? "Send reply" : "Send message"}
            disabled={!canSend}
            className="rounded-full"
          >
            <ArrowUp />
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-0.5 px-2 pb-1.5">
          <button
            type="button"
            aria-label="Toggle formatting"
            aria-pressed={showFormat}
            title="Formatting"
            onClick={() => setShowFormat((v) => !v)}
            className={cn(
              fmtBtn,
              "w-auto px-2 text-xs font-medium",
              showFormat && "text-foreground underline underline-offset-4",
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
            <Smile className="size-4" />
          </button>
          {picking && <EmojiPicker select={insertText} close={() => setPicking(false)} />}
          <button
            type="button"
            className={fmtBtn}
            aria-label="Mention someone"
            title="Mention"
            onClick={() => {
              const next = draft + (draft && !draft.endsWith(" ") ? " @" : "@");
              onDraft(next);
              setDismissed(null);
              setCaret(next.length);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            <AtSign className="size-4" />
          </button>
          <span className="flex-1" />
          {microphone}
          <button
            type="submit"
            aria-label={compact ? "Send reply" : "Send message"}
            disabled={!canSend}
            className={cn(
              "inline-flex h-7 items-center justify-center rounded-md px-2.5 transition-colors",
              canSend
                ? "bg-emerald-600 text-white hover:bg-emerald-500"
                : "text-muted-foreground/40",
            )}
          >
            <SendHorizontal className="size-3.5" />
          </button>
        </div>
      )}
    </form>
  );
}

import { useContext, useState } from "react";
import type { TeamCommand, TeamMessage } from "@concors/api-client";
import {
  Bookmark,
  BookmarkCheck,
  Clipboard,
  Ellipsis,
  ListPlus,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Quote,
  RotateCcw,
  SmilePlus,
  ThumbsUp,
  ThumbsDown,
  Trash2,
} from "lucide-react";
import { cn } from "cn";
import { CopyButton } from "@/agents/markdown";
import { copyText } from "@/lib/clipboard";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { EmojiPicker } from "./emoji-picker";
import { TaskEditor } from "./task-editor";
import { QUICK_EMOJIS } from "./emojis";
import { manualBoardsEnabled, shortTime } from "./state";
const quick = QUICK_EMOJIS.slice(0, 4);
export type MessageAction = Extract<TeamCommand, { messageId: string }>;
export function MessageActions({
  message: m,
  roomId,
  saved,
  mine,
  agentChat,
  askAgain,
  react,
  reply,
  quote,
  update,
  edit,
  onError,
}: {
  message: TeamMessage;
  roomId: string;
  saved: boolean;
  mine: boolean;
  agentChat: boolean;
  askAgain: (() => void) | undefined;
  react: (emoji: string) => void;
  reply: (() => void) | undefined;
  quote: (text: string) => void;
  update: (command: MessageAction) => Promise<boolean>;
  edit: () => void;
  onError: (error: string) => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const [dialog, setDialog] = useState<"emoji" | "delete" | "task" | null>(null);
  const [selection, setSelection] = useState("");
  const close = () => setDialog(null);
  const target = { roomId, messageId: m.id };
  const save = () => void update({ kind: "save_message", active: !saved, ...target });
  const saveLabel = saved ? "Remove from saved" : "Save for later";
  const Save = saved ? BookmarkCheck : Bookmark;
  const row = (
    <div
      className={cn(
        agentChat
          ? cn(
              // Quiet actions: the secondary icon colour, primary on hover, keyboard focus or an open menu.
              "mt-ds-1 flex max-w-full flex-wrap items-center text-fg-secondary [&_.mobile-copy-button]:size-[28px] [&_button]:text-fg-secondary [&_button:focus-visible]:text-fg-primary [&_button:hover]:text-fg-primary [&_button[aria-expanded=true]]:text-fg-primary [&_svg]:size-ds-icon-md",
            )
          : compact
            ? "order-last -mr-2"
            : "pointer-events-none absolute -top-3.5 right-2 z-10 flex items-center rounded-ds-md ds-glass p-0.5 opacity-0 transition-opacity duration-(--ds-motion-duration-hover) group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 has-[[data-state=open]]:opacity-100",
      )}
    >
      {agentChat && (
        <>
          {m.text && <CopyButton text={m.text} />}
          {mine && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Edit message"
              title="Edit message"
              onClick={edit}
            >
              <Pencil />
            </Button>
          )}
          {askAgain && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Ask again"
              title="Ask again in composer"
              onClick={askAgain}
            >
              <RotateCcw />
            </Button>
          )}
          {m.botId && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="React with 👍"
                title="Thumbs up"
                onClick={() => react("👍")}
              >
                <ThumbsUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="React with 👎"
                title="Thumbs down"
                onClick={() => react("👎")}
              >
                <ThumbsDown />
              </Button>
            </>
          )}
        </>
      )}
      {!compact && !agentChat && (
        <>
          {quick.map((emoji) => (
            <button
              key={emoji}
              className="size-[28px] rounded-ds-pill text-base outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
              aria-label={"React with " + emoji}
              title={"React with " + emoji}
              onClick={() => react(emoji)}
            >
              {emoji}
            </button>
          ))}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add reaction"
            title="Add reaction"
            onClick={() => setDialog("emoji")}
          >
            <SmilePlus />
          </Button>
        </>
      )}
      {(!compact || agentChat) && (
        <>
          {reply && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Reply in thread"
              title="Reply in thread"
              onClick={reply}
            >
              <MessageSquare />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={saveLabel}
            title={saveLabel}
            onClick={save}
          >
            <Save className={saved ? "fill-current" : ""} />
          </Button>
        </>
      )}
      <DropdownMenu
        onOpenChange={(open) => {
          if (!open) setSelection("");
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size={compact ? "icon-xl" : "icon-sm"}
            aria-label={compact ? "Message actions" : "More actions"}
            title="More actions"
            onPointerDownCapture={(e) => {
              // Read the selection before the menu takes focus. Never copy across messages.
              const body = e.currentTarget
                .closest("[data-team-message]")
                ?.querySelector("[data-team-text]");
              const range = window.getSelection();
              setSelection(
                range && body?.contains(range.anchorNode) && body.contains(range.focusNode)
                  ? range.toString()
                  : "",
              );
            }}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className={cn("w-56", compact && "[&_[role=menuitem]]:min-h-10")}
        >
          {(compact || agentChat) && (
            <div className="grid grid-cols-5">
              {quick.map((emoji) => (
                <DropdownMenuItem
                  key={emoji}
                  className="justify-center text-lg"
                  aria-label={"React with " + emoji}
                  onSelect={() => react(emoji)}
                >
                  {emoji}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem
                className="justify-center"
                aria-label="Add reaction"
                onSelect={() => setDialog("emoji")}
              >
                <SmilePlus />
              </DropdownMenuItem>
            </div>
          )}
          {compact && !agentChat && (
            <>
              {reply && (
                <DropdownMenuItem onSelect={reply}>
                  <MessageSquare />
                  Reply in thread
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={save}>
                <Save />
                {saveLabel}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem onSelect={() => quote(selection || m.text)}>
            <Quote />
            {selection ? "Quote selection" : "Quote reply"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void update({ kind: "pin_message", ...target, active: !m.pinnedAt })}
          >
            {m.pinnedAt ? (
              <>
                <PinOff />
                Unpin message
              </>
            ) : (
              <>
                <Pin />
                Pin message
              </>
            )}
          </DropdownMenuItem>
          {manualBoardsEnabled && (
            <DropdownMenuItem onSelect={() => setDialog("task")}>
              <ListPlus />
              Create task
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={async () => {
              try {
                await copyText(selection || m.text);
              } catch {
                onError("Couldn’t access the clipboard. Select the message text to copy it.");
              }
            }}
          >
            <Clipboard />
            {selection ? "Copy selection" : "Copy text"}
          </DropdownMenuItem>
          {mine && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={edit}>
                <Pencil />
                Edit message
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}>
                <Trash2 />
                Delete message
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {agentChat && (
        <time
          dateTime={m.createdAt}
          title={new Date(m.createdAt).toLocaleString()}
          className={cn(
            "px-1.5 text-xs tabular-nums",
            mine && "order-first",
            !compact &&
              "opacity-0 transition-opacity group-focus-within/msg:opacity-100 group-hover/msg:opacity-100",
          )}
        >
          {shortTime(m.createdAt)}
        </time>
      )}
    </div>
  );
  return (
    <>
      {agentChat ? (
        // Bubble chat: the actions take no room until the message is hovered, a control in it has
        // keyboard focus or its menu is open, so bubbles in a group stay 4 apart. Always shown on
        // a touch screen and in the phone layout.
        <div
          className={cn(
            "grid grid-rows-[0fr] transition-[grid-template-rows] duration-(--ds-motion-duration-hover) group-hover/msg:grid-rows-[1fr] focus-within:grid-rows-[1fr] has-[[data-state=open]]:grid-rows-[1fr] motion-reduce:transition-none [@media(hover:none)]:grid-rows-[1fr]",
            compact && "grid-rows-[1fr]",
          )}
        >
          <div className="min-h-0 overflow-hidden px-px">{row}</div>
        </div>
      ) : (
        row
      )}
      {dialog === "emoji" && <EmojiPicker select={react} close={close} />}
      {manualBoardsEnabled && dialog === "task" && (
        <TaskEditor
          initial={{
            title: m.text.split("\n")[0]?.slice(0, 120) ?? "",
            description: m.text.slice(0, 4000),
          }}
          onClose={close}
        />
      )}
      {dialog === "delete" && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) close();
          }}
        >
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete this message?</DialogTitle>
              <DialogDescription>
                It will be removed for everyone. Replies will stay in the thread.
              </DialogDescription>
            </DialogHeader>
            <p className="line-clamp-4 text-ui wrap-anywhere">{m.text}</p>
            <DialogFooter>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  close();
                  await update({ kind: "delete_message", ...target });
                }}
              >
                Delete message
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function EditMessage({
  message,
  save,
  close,
}: {
  message: TeamMessage;
  save: (text: string) => Promise<boolean>;
  close: () => void;
}) {
  const [text, setText] = useState(message.text);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="my-1 space-y-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim() || busy) return;
        setBusy(true);
        try {
          if (text.trim() === message.text || (await save(text.trim()))) close();
        } finally {
          setBusy(false);
        }
      }}
    >
      <Textarea
        autoFocus
        aria-label="Edit message text"
        maxLength={4000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button size="md" type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={busy || !text.trim()}>
          Save edit
        </Button>
      </div>
    </form>
  );
}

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
  SmilePlus,
  Trash2,
} from "lucide-react";
import { cn } from "cn";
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
const quick = QUICK_EMOJIS.slice(0, 4);
export type MessageAction = Extract<TeamCommand, { messageId: string }>;
export function MessageActions({
  message: m,
  roomId,
  saved,
  mine,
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
  react: (emoji: string) => void;
  reply: (() => void) | undefined;
  quote: () => void;
  update: (command: MessageAction) => Promise<boolean>;
  edit: () => void;
  onError: (error: string) => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const [dialog, setDialog] = useState<"emoji" | "delete" | "task" | null>(null);
  const close = () => setDialog(null);
  const target = { roomId, messageId: m.id };
  const save = () => void update({ kind: "save_message", active: !saved, ...target });
  const saveLabel = saved ? "Remove from saved" : "Save for later";
  const Save = saved ? BookmarkCheck : Bookmark;
  return (
    <>
      <div
        className={cn(
          compact
            ? "order-last -mr-2"
            : "pointer-events-none absolute -top-3.5 right-2 z-10 flex items-center rounded-lg border bg-popover p-0.5 opacity-0 shadow-sm transition-opacity group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 has-[[data-state=open]]:opacity-100",
        )}
      >
        {!compact && (
          <>
            {quick.map((emoji) => (
              <button
                key={emoji}
                className="size-7 rounded-md text-base hover:bg-muted"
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
              <Save className={saved ? "text-[var(--link)]" : ""} />
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={compact ? "size-10" : ""}
              aria-label={compact ? "Message actions" : "More actions"}
              title="More actions"
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className={cn("w-56", compact && "[&_[role=menuitem]]:min-h-10")}
          >
            {compact && (
              <>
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
            <DropdownMenuItem onSelect={quote}>
              <Quote />
              Quote reply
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
            <DropdownMenuItem onSelect={() => setDialog("task")}>
              <ListPlus />
              Create task
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={async () => {
                try {
                  await navigator.clipboard.writeText(m.text);
                } catch {
                  onError("Couldn’t access the clipboard. Select the message text to copy it.");
                }
              }}
            >
              <Clipboard />
              Copy text
            </DropdownMenuItem>
            {mine && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={edit}>
                  <Pencil />
                  Edit message
                </DropdownMenuItem>
                <DropdownMenuItem className="text-destructive" onSelect={() => setDialog("delete")}>
                  <Trash2 />
                  Delete message
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {dialog === "emoji" && <EmojiPicker select={react} close={close} />}
      {dialog === "task" && (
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
        <Button size="sm" type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !text.trim()}>
          Save edit
        </Button>
      </div>
    </form>
  );
}

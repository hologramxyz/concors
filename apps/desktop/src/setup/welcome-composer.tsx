import { ChevronDown, FolderOpen, FolderPlus, GitBranch } from "lucide-react";
import { useRef, useState } from "react";
import { useTextareaAutosize } from "@/agents/use-textarea-autosize";
import { Button } from "@/components/ui/button";
import { ComposerShell } from "@/components/ui/composer-shell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type WelcomeStart = (
  action: "send" | "new" | "open" | "clone",
  message: string,
  trigger?: HTMLElement | null,
) => void;

/** Only Send starts a turn. The project menu can open a project with an unsent draft. */
export function WelcomeComposer({
  disabled,
  onStart,
}: {
  disabled: boolean;
  onStart: WelcomeStart;
}) {
  const [draft, setDraft] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useTextareaAutosize(field, draft, true, false);
  const canSend = !disabled && !!draft.trim();
  return (
    <ComposerShell
      className="w-full text-left"
      canSend={canSend}
      onSend={() => onStart("send", draft.trim())}
      controls={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} type="button" variant="ghost" disabled={disabled}>
              <FolderPlus aria-hidden />
              New project
              <ChevronDown aria-hidden className="size-ds-icon-sm" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => onStart("new", draft)}>
              <FolderPlus /> New project
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onStart("open", draft, trigger.current)}>
              <FolderOpen /> Open folder
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onStart("clone", draft, trigger.current)}>
              <GitBranch /> Clone repository
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <textarea
        ref={field}
        aria-label="First message"
        placeholder="Ask anything…"
        className="agent-composer-input block max-h-[40dvh] ds-composer-text w-full resize-none bg-transparent text-sm outline-none placeholder:text-fg-tertiary"
        rows={1}
        maxLength={16000}
        value={draft}
        readOnly={disabled}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          )
            return;
          event.preventDefault();
          if (canSend && !event.repeat) event.currentTarget.form?.requestSubmit();
        }}
      />
    </ComposerShell>
  );
}

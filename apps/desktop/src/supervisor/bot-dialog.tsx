import { useContext, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import type { SupervisorBot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BOT_ROLES, botRole } from "./bot-roles";
import {
  BOT_BODIES,
  BOT_COLORS,
  BOT_FACES,
  BOT_MATERIALS,
  DEFAULT_BOT_APPEARANCE,
  type BotAppearance,
} from "./bot-appearance-options";
import { BotCharacterPreview } from "./bot-character-preview";

/**
 * Names a bot, gives it a role and shapes its character. Used to make a bot and, from its avatar,
 * to change one: then it starts from the bot's name and role, and Save waits for a change to
 * either. The character's choices (body, colour, material, face) only show in the preview for now;
 * nothing saves them yet, so both start from the first option of each group.
 *
 * On a desktop the preview, name and role sit on the left and the choices on the right, which
 * scrolls alone when the window is short. On a phone the sheet keeps the preview and name at its
 * top and scrolls the rest under them.
 */
export function BotDialog({
  title,
  submit,
  name: initialName = "",
  role: initialRole = "",
  onSubmit,
  onClose,
}: {
  title: string;
  submit: string;
  name?: string;
  role?: string;
  onSubmit: (name: string, role: string) => Promise<void>;
  onClose: () => void;
}) {
  const phone = useContext(CompactLayoutContext);
  const [name, setName] = useState(initialName);
  const [role, setRole] = useState(initialRole);
  const [appearance, setAppearance] = useState<BotAppearance>(DEFAULT_BOT_APPEARANCE);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  // What opened the dialog ("+", a bot's avatar or its menu), to take focus back on close: the
  // dialog has no Radix trigger, so Radix alone would leave focus on the page.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  const changed = name.trim() !== initialName.trim() || role.trim() !== initialRole.trim();
  const ready = !!name.trim() && changed && !pending;
  const choose = <K extends keyof BotAppearance>(key: K, value: BotAppearance[K]) =>
    setAppearance((current) => ({ ...current, [key]: value }));

  const preview = (
    <div className="flex items-center justify-center rounded-lg bg-muted/50 p-4">
      <BotCharacterPreview {...appearance} className={phone ? "size-[96px]" : "size-[200px]"} />
    </div>
  );
  const nameField = (
    <Input
      ref={first}
      aria-label="Name"
      placeholder="Name"
      value={name}
      maxLength={60}
      disabled={pending}
      autoComplete="off"
      onChange={(event) => setName(event.target.value)}
    />
  );
  const roleFields = (
    <div className="space-y-2">
      <Input
        aria-label="Role"
        placeholder="Role"
        value={role}
        maxLength={200}
        disabled={pending}
        autoComplete="off"
        onChange={(event) => setRole(event.target.value)}
      />
      {/* Fills the role; the field stays free to edit or clear. */}
      <div role="group" aria-label="Role choices" className="flex flex-wrap gap-1.5">
        {BOT_ROLES.map((choice) => (
          <Button
            key={choice}
            type="button"
            size="xs"
            variant={botRole(role) === choice ? "secondary" : "outline"}
            aria-pressed={botRole(role) === choice}
            disabled={pending}
            onClick={() => setRole(choice)}
          >
            {choice}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
  const groups = (
    <div className="flex flex-col gap-4">
      <ChoiceGroup title="Body" className="grid grid-cols-4 gap-1.5">
        {(group) =>
          BOT_BODIES.map((option) => (
            <ChoiceTile
              key={option.id}
              group={group}
              label={option.label}
              checked={appearance.body === option.id}
              disabled={pending}
              onChoose={() => choose("body", option.id)}
              thumbnail={option.label}
            />
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup
        title="Color"
        className={phone ? "grid grid-cols-6 justify-items-center" : "flex justify-between px-1"}
      >
        {(group) =>
          BOT_COLORS.map((option) => (
            <ColorSwatch
              key={option.id}
              group={group}
              label={option.label}
              value={option.value}
              checked={appearance.color === option.id}
              disabled={pending}
              onChoose={() => choose("color", option.id)}
            />
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup title="Material" className="grid grid-cols-3 gap-1.5">
        {(group) =>
          BOT_MATERIALS.map((option) => (
            <ChoiceTile
              key={option.id}
              group={group}
              label={option.label}
              checked={appearance.material === option.id}
              disabled={pending}
              onChoose={() => choose("material", option.id)}
              compact
            />
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup title="Face" className="grid grid-cols-5 gap-1.5">
        {(group) =>
          BOT_FACES.map((option) => (
            <ChoiceTile
              key={option.id}
              group={group}
              label={option.label}
              checked={appearance.face === option.id}
              disabled={pending}
              onChoose={() => choose("face", option.id)}
              thumbnail={option.label}
            />
          ))
        }
      </ChoiceGroup>
    </div>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className={cn("overflow-hidden", !phone && "max-w-[820px]")}
        aria-describedby={undefined}
        showCloseButton={!pending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          first.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          // The phone's sheet hands focus back itself.
          if (phone) return;
          event.preventDefault();
          if (opener?.isConnected) opener.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          data-bot-dialog-form=""
          className="flex min-h-0 flex-1 flex-col gap-5"
          onKeyDown={(event) => {
            // Enter on a choice submits too, as it does in the fields.
            const target = event.target as HTMLElement;
            if (event.key !== "Enter" || !(target instanceof HTMLInputElement)) return;
            if (target.type !== "radio") return;
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            setPending(true);
            setError(null);
            void onSubmit(name.trim(), role.trim())
              .then(onClose)
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : "Could not save the bot"),
              )
              .finally(() => setPending(false));
          }}
        >
          {phone ? (
            <>
              <div className="flex shrink-0 flex-col gap-3">
                {preview}
                {nameField}
              </div>
              <DialogBody data-bot-dialog-scroll="" className="-mx-1 flex-1 px-1">
                <div className="flex flex-col gap-5 pb-1">
                  {roleFields}
                  {groups}
                </div>
              </DialogBody>
            </>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-[minmax(0,1fr)] gap-6">
              <div className="flex min-w-0 flex-col gap-3">
                {preview}
                {nameField}
                {roleFields}
              </div>
              <DialogBody data-bot-dialog-scroll="" className="-m-1 p-1">
                {groups}
              </DialogBody>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One of the character's groups: a radio group under a section label. Its options are native
 * radios sharing one name, so arrow keys move between them and Tab moves to the next group.
 */
function ChoiceGroup({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: (group: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={`${id}-title`}>
      <div
        id={`${id}-title`}
        className="mb-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
      >
        {title}
      </div>
      <div className={className}>{children(`${id}-choice`)}</div>
    </div>
  );
}

/**
 * A tile with a slot for its thumbnail: the option's label until a silhouette or face takes its
 * place, at the same size. `compact` tiles (materials) are a single line of text.
 */
function ChoiceTile({
  group,
  label,
  checked,
  disabled,
  onChoose,
  thumbnail,
  compact = false,
}: {
  group: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChoose: () => void;
  thumbnail?: ReactNode;
  compact?: boolean;
}) {
  return (
    <label
      className={cn(
        "mobile-tap-target relative flex min-w-0 cursor-pointer items-center justify-center rounded-lg border px-1 text-center transition-colors hover:bg-muted/70 has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:cursor-default has-disabled:opacity-50 motion-reduce:transition-none",
        compact ? "min-h-[36px] text-sm font-medium" : "h-[48px]",
      )}
    >
      <input
        className="sr-only"
        type="radio"
        name={group}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={onChoose}
      />
      {compact ? (
        <span className="truncate">{label}</span>
      ) : (
        <span
          data-choice-thumbnail=""
          aria-hidden="true"
          className="flex size-full min-w-0 items-center justify-center text-xs leading-tight [overflow-wrap:anywhere] text-muted-foreground"
        >
          {thumbnail}
        </span>
      )}
    </label>
  );
}

/** A round swatch named by its tooltip and its radio's label, with the selection ring when chosen. */
function ColorSwatch({
  group,
  label,
  value,
  checked,
  disabled,
  onChoose,
}: {
  group: string;
  label: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <label className="mobile-tap-target relative flex cursor-pointer items-center justify-center has-disabled:cursor-default has-disabled:opacity-50">
          <input
            className="peer sr-only"
            type="radio"
            name={group}
            aria-label={label}
            checked={checked}
            disabled={disabled}
            onChange={onChoose}
          />
          <span
            aria-hidden="true"
            data-swatch=""
            className="size-[22px] rounded-full ring-offset-2 ring-offset-popover peer-checked:ring-2 peer-checked:ring-ring peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
            style={{ background: value }}
          />
        </label>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A bot's settings, from its avatar on its page or Edit in its sidebar row's menu. */
export function BotSettingsDialog({ bot, onClose }: { bot: SupervisorBot; onClose: () => void }) {
  const connection = useContext(TerminalConnectionContext);
  return (
    <BotDialog
      key={bot.id}
      title={bot.name}
      submit="Save"
      name={bot.name}
      role={bot.role ?? ""}
      onSubmit={async (name, role) => {
        if (!connection) throw new Error("Connect to this machine to change the bot.");
        const result = await connection.requestSupervisor(
          { kind: "update-bot", botId: bot.id, name, role },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      }}
      onClose={onClose}
    />
  );
}

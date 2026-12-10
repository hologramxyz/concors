import { useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import {
  DEFAULT_APPEARANCE,
  SupervisorCharacter,
  defaultRegistry,
  sameAppearance,
  supervisorBody,
  type CharacterAppearance,
  type MaterialStatus,
} from "@concors/supervisor-character";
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
import { BotCharacterPreview } from "./bot-character-preview";
import { BodyGlyph } from "./bot-character-glyph";
import { paletteColor } from "./bot-palette";
import { supervisorLook } from "./bot-look";
import { useReducedMotion } from "./reduced-motion";
import { SUPERVISOR_NAME, useSupervisorAppearance, useSupervisorName } from "./supervisor-identity";

/** The sidebar lists' motion (`.sidebar-collapse` in styles.css), which the pending state fades with. */
const COLLAPSE_MS = 200;

/** The character's options, in the registry's order: its ids, labels and colours. */
const BODIES = [...defaultRegistry.bodies.values()];
const PALETTES = [...defaultRegistry.palettes.values()];
const MATERIALS = [...defaultRegistry.materials.values()];
const FACES = [...defaultRegistry.faces.values()];

/** The Body and Face tiles' silhouettes: the text colour, which `BodyGlyph` draws at 30%. */
const GLYPH = "text-foreground";

/**
 * Body and Face share one grid: six equal columns across the whole column (Body 6 x 2, Face 6 + 3),
 * so their tiles are one size.
 */
const GLYPH_GRID = "grid grid-cols-6 gap-1.5";

/** How long the tiles wait for the board before following a new body anyway. */
const TILE_BODY_WAIT_MS = 2000;
/** A new body drawn sooner than this shows no pending state: the choice is already there. */
const BODY_PENDING_MS = 150;
/** While a new body builds, the board and the tiles that follow it, at the disabled opacity. */
const PENDING_OPACITY = 0.5;

/** A choice tile: a bordered square, filled and outlined when chosen, ringed on keyboard focus. */
const TILE =
  "mobile-tap-target relative flex min-w-0 cursor-pointer items-center justify-center rounded-lg border transition-colors hover:bg-muted/70 motion-reduce:transition-none has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:cursor-default has-disabled:opacity-50";

/**
 * Names the Supervisor and shapes its character, from its avatar on its page or Customize in its
 * sidebar row's menu. It starts from the saved name and look (or "Supervisor" and the package's
 * default look), and Save waits for a change to either.
 *
 * On a desktop a preview board fills the left side: the live character with the name under it,
 * then the main button. The title and the four groups fill the right. On a phone the sheet keeps
 * the board at its top and scrolls the groups under it.
 */
export function BotDialog({
  title,
  submit,
  name: initialName = "",
  appearance: initialAppearance = DEFAULT_APPEARANCE,
  onSubmit,
  onClose,
}: {
  title: string;
  submit: string;
  name?: string;
  /** The look it starts from: the saved one, or the package's default. */
  appearance?: CharacterAppearance;
  onSubmit: (name: string, appearance: CharacterAppearance) => Promise<void>;
  onClose: () => void;
}) {
  const phone = useContext(CompactLayoutContext);
  // As large as a tile allows: about 40px in a desktop tile, more in a phone's wider one.
  const glyphSize = phone ? 44 : 40;
  const [name, setName] = useState(initialName);
  const [appearance, setAppearance] = useState<CharacterAppearance>(initialAppearance);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  // What opened the dialog (the avatar or the row's menu), to take focus back on close: the
  // dialog has no Radix trigger, so Radix alone would leave focus on the page.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  const changed =
    name.trim() !== initialName.trim() || !sameAppearance(appearance, initialAppearance);
  const ready = !!name.trim() && changed && !pending;
  const choose = (patch: Partial<CharacterAppearance>) =>
    setAppearance((current) => ({ ...current, ...patch }));
  // A new body shows on the board first: the tiles take it once the board has drawn it, so they
  // never compete with it for the first build of that body. Where the board cannot draw, they
  // follow at once; a board that never reports still lets them follow after a short wait.
  const [tileBody, setTileBodyState] = useState(appearance.body);
  // The body that has taken long enough to build to show as pending; cleared once the tiles
  // follow, so choosing it again starts afresh.
  const [slowBody, setSlowBody] = useState<string | null>(null);
  const setTileBody = (body: string) => {
    setTileBodyState(body);
    setSlowBody(null);
  };
  const [boardStatus, setBoardStatus] = useState<MaterialStatus>("loading");
  const wantedBody = useRef(appearance.body);
  useEffect(() => {
    wantedBody.current = appearance.body;
  }, [appearance.body]);
  const boardDraws = boardStatus !== "unsupported" && boardStatus !== "failed";
  const shownBody = boardDraws ? tileBody : appearance.body;
  useEffect(() => {
    if (!boardDraws || tileBody === appearance.body) return;
    const timer = setTimeout(() => setTileBody(appearance.body), TILE_BODY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [appearance.body, boardDraws, tileBody]);
  const onBoardStatus = (status: MaterialStatus) => {
    setBoardStatus(status);
    if (status === "ready") setTileBody(wantedBody.current);
  };
  // A body the board has not drawn yet: once it takes longer than a moment, the board (still its
  // previous character) and the tiles that follow it dim until it draws, so the choice shows it
  // registered, then come back with the characters' fade.
  const building = boardDraws && tileBody !== appearance.body;
  useEffect(() => {
    if (!building) return;
    const body = appearance.body;
    const timer = setTimeout(() => setSlowBody(body), BODY_PENDING_MS);
    return () => clearTimeout(timer);
  }, [building, appearance.body]);
  const bodyPending = building && slowBody === appearance.body;
  const reduced = useReducedMotion();
  const pendingStyle = {
    opacity: bodyPending ? PENDING_OPACITY : 1,
    transition: reduced ? undefined : `opacity ${COLLAPSE_MS}ms cubic-bezier(0.2, 0, 0, 1)`,
  };
  const tileShape = defaultRegistry.bodies.get(shownBody) ?? supervisorBody;
  // Each material tile draws the current look, with the settled body, in its own material.
  const materialLooks = useMemo(
    () => MATERIALS.map((material) => ({ ...appearance, body: shownBody, material: material.id })),
    [appearance, shownBody],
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
      // Large on a desktop, as the main button under it; the phone's sheet sets its own height.
      size={phone ? "default" : "xl"}
      className="w-full max-w-[280px] text-center md:text-base"
      onChange={(event) => setName(event.target.value)}
    />
  );
  const submitButton = (
    <Button
      type="submit"
      size={phone ? "lg" : "xl"}
      disabled={!ready}
      className={phone ? "w-full" : "w-full max-w-[280px]"}
    >
      {submit}
    </Button>
  );
  const errorMessage = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
  // The character centred in the room above the name; at the bottom, the main button as wide as
  // the name.
  const board = phone ? (
    <div
      data-bot-board=""
      className="flex max-h-[140px] min-w-0 shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-muted/50 p-2"
    >
      <div data-body-pending={bodyPending ? "" : undefined} style={pendingStyle}>
        <BotCharacterPreview appearance={appearance} size={72} onMaterialStatus={onBoardStatus} />
      </div>
      {nameField}
    </div>
  ) : (
    <div
      data-bot-board=""
      className="flex min-h-0 min-w-0 flex-col items-center gap-4 rounded-lg bg-muted/50 p-6"
    >
      <div
        data-body-pending={bodyPending ? "" : undefined}
        className="flex min-h-0 w-full flex-1 items-center justify-center"
        style={pendingStyle}
      >
        <BotCharacterPreview appearance={appearance} size={200} onMaterialStatus={onBoardStatus} />
      </div>
      {nameField}
      {errorMessage}
      {submitButton}
    </div>
  );

  const groups = (
    <div className="flex flex-col gap-4">
      <ChoiceGroup title="Body" className={GLYPH_GRID}>
        {(group) =>
          BODIES.map((body) => (
            <ChoiceOption
              key={body.id}
              group={group}
              label={body.label}
              checked={appearance.body === body.id}
              disabled={pending}
              onChoose={() => choose({ body: body.id })}
              className={cn(TILE, "h-[56px]", GLYPH)}
            >
              <BodyGlyph shape={body} size={glyphSize} />
            </ChoiceOption>
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup
        title="Color"
        className={phone ? "grid grid-cols-6 justify-items-center" : "flex justify-between px-1"}
      >
        {(group) =>
          PALETTES.map((palette) => (
            <ChoiceOption
              key={palette.id}
              group={group}
              label={palette.label}
              checked={appearance.palette === palette.id}
              disabled={pending}
              onChoose={() => choose({ palette: palette.id })}
              className="mobile-tap-target relative flex cursor-pointer items-center justify-center has-disabled:cursor-default has-disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                data-swatch=""
                // A circle on the phone too, whose stylesheet squares off other round shapes.
                className="size-[22px] rounded-[50%] ring-offset-2 ring-offset-popover peer-checked:ring-2 peer-checked:ring-ring peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
                style={{ background: paletteColor(palette.id) }}
              />
            </ChoiceOption>
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup title="Material" className="grid grid-cols-3 gap-1.5">
        {(group) =>
          MATERIALS.map((material, index) => (
            <ChoiceOption
              key={material.id}
              group={group}
              label={material.label}
              checked={appearance.material === material.id}
              disabled={pending}
              onChoose={() => choose({ material: material.id })}
              className={cn(TILE, "h-[68px]")}
            >
              {/* Still: only the board's character moves. */}
              <span
                data-tile-pending={bodyPending ? "" : undefined}
                className="flex"
                style={pendingStyle}
              >
                <SupervisorCharacter
                  appearance={materialLooks[index] ?? appearance}
                  state="idle"
                  size={56}
                  paused
                  reducedMotion
                  cursorTracking={false}
                  bodyMotion={false}
                  furMotion={false}
                  brushing={false}
                  label=""
                  renderUnavailable={() => (
                    <span className="text-sm font-medium" data-material-fallback="">
                      {material.label}
                    </span>
                  )}
                />
              </span>
            </ChoiceOption>
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup title="Face" className={GLYPH_GRID}>
        {(group) =>
          FACES.map((face) => (
            <ChoiceOption
              key={face.id}
              group={group}
              label={face.label}
              checked={appearance.face === face.id}
              disabled={pending}
              onChoose={() => choose({ face: face.id })}
              className={cn(TILE, "h-[56px]", GLYPH)}
            >
              {/* The face on the chosen body, in the Body tiles' grey. */}
              <span
                data-tile-pending={bodyPending ? "" : undefined}
                className="flex"
                style={pendingStyle}
              >
                <BodyGlyph shape={tileShape} face={face} size={glyphSize} />
              </span>
            </ChoiceOption>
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
        className={cn("overflow-hidden", !phone && "max-w-[820px] p-2")}
        aria-describedby={undefined}
        showCloseButton={!pending}
        onOpenAutoFocus={(event) => {
          // On the name.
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
        <form
          data-bot-dialog-form=""
          className={cn(
            "flex min-h-0 flex-1",
            phone ? "flex-col" : "grid grid-cols-2 grid-rows-[minmax(0,1fr)]",
          )}
          onKeyDown={(event) => {
            // Enter on a choice submits too, as it does in the name field.
            const target = event.target;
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
            void onSubmit(name.trim(), appearance)
              .then(onClose)
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : "Could not save the Supervisor"),
              )
              .finally(() => setPending(false));
          }}
        >
          {phone ? (
            <>
              <DialogHeader className="mb-4">
                <DialogTitle>{title}</DialogTitle>
              </DialogHeader>
              {board}
              <DialogBody data-bot-dialog-scroll="" className="-mx-1 mt-4 flex-1 px-1">
                <div className="flex flex-col gap-5 pb-5">
                  {errorMessage}
                  {groups}
                </div>
              </DialogBody>
              {/* Meets the scrolling part: no gap above its divider. */}
              <DialogFooter className="mt-0!">{submitButton}</DialogFooter>
            </>
          ) : (
            <>
              {board}
              <div
                data-bot-dialog-side=""
                className="flex min-h-0 min-w-0 flex-col gap-4 py-4 pr-4 pl-6"
              >
                <DialogHeader>
                  <DialogTitle>{title}</DialogTitle>
                </DialogHeader>
                <DialogBody data-bot-dialog-scroll="" className="-m-1 flex-1 p-1">
                  {groups}
                </DialogBody>
              </div>
            </>
          )}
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

/** An option named only by its radio's label and its tooltip; what it shows is `children`. */
function ChoiceOption({
  group,
  label,
  checked,
  disabled,
  onChoose,
  className,
  children,
}: {
  group: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChoose: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <label className={className}>
          <input
            className="peer sr-only"
            type="radio"
            name={group}
            aria-label={label}
            checked={checked}
            disabled={disabled}
            onChange={onChoose}
          />
          {children}
        </label>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The Supervisor's name and look, from its avatar on its page and Customize in its sidebar row's
 * menu. It opens on the saved name and look, or "Supervisor" and the package's default look, which
 * are saved only when the person saves.
 */
export function SupervisorSettingsDialog({ onClose }: { onClose: () => void }) {
  const connection = useContext(TerminalConnectionContext);
  const stored = useSupervisorAppearance();
  const saved = useSupervisorName();
  // Read once: the dialog keeps its draft while the workspace updates.
  const [look] = useState(() => supervisorLook(stored).appearance);
  const [name] = useState(saved || SUPERVISOR_NAME);
  return (
    <BotDialog
      title="Customize Supervisor"
      submit="Save"
      name={name}
      appearance={look}
      onSubmit={async (next, appearance) => {
        if (!connection) throw new Error("Connect to this machine to change the Supervisor.");
        const result = await connection.requestSupervisor(
          { kind: "update-supervisor", appearance, name: next },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      }}
      onClose={onClose}
    />
  );
}

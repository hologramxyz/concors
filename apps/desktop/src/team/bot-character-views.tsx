// Lazy-loaded 3D character views for Team Bots (ported from Dekid's @concors/supervisor-character
// customization). Loaded only when a 3D character is drawn or customized so initial startup stays
// light without three.js.
import "@concors/supervisor-character/styles.css";
import type { CharacterState } from "@concors/supervisor-character";
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ComponentType,
  type ReactNode,
} from "react";
import { cn } from "cn";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  MessageSquare,
  Pencil,
  Plus,
  User,
} from "lucide-react";
import {
  SupervisorCharacter,
  DEFAULT_APPEARANCE,
  defaultRegistry,
  sameAppearance,
  supervisorBody,
  type BodyShapeDefinition,
  type CharacterAppearance,
  type FaceDefinition,
  type MaterialStatus,
  type RigFrame,
} from "@concors/supervisor-character";
import { Button } from "@/components/ui/button";
import { EdgeFade } from "@/components/ui/edge-fade";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { InlineError, InlineErrorForm } from "@/components/ui/inline-errors";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CHARACTER_MIN, canDrawCharacter, useReducedMotion } from "./bot-character-support";
import { BotSettingsInPane } from "./bot-settings-pane";
import { BotHeaderLayout } from "./bot-header";
import { BotSettingsScroll, BotSettingsSubView } from "./bot-settings-panel";
import { EvenTitleRows } from "@/views/even-title-rows";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { twoPane, useStacked } from "./two-pane-dialog";
import { paletteColor, resolveBotAppearance } from "./bot-palette";
import { ProviderMark } from "./provider-mark";
import { providerMark } from "./external-provider";
import { freeBotName } from "./bot-profile";

const BODIES = [...defaultRegistry.bodies.values()];
const PALETTES = [...defaultRegistry.palettes.values()];
const MATERIALS = [...defaultRegistry.materials.values()];
const FACES = [...defaultRegistry.faces.values()];

const COLLAPSE_MS = 200;
const GLYPH_OPACITY = 0.3;
const FACE_ORIGIN = { x: 120, y: 117 };
const TILE_BODY_WAIT_MS = 2000;
const BODY_PENDING_MS = 150;
const PENDING_OPACITY = 0.5;

const GLYPH = "text-foreground";
const GLYPH_GRID = "grid grid-cols-6 gap-1.5 max-[380px]:grid-cols-4";
const TILE =
  "mobile-tap-target relative flex min-w-0 cursor-pointer items-center justify-center rounded-lg border transition-colors hover:bg-muted/70 motion-reduce:transition-none has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-1 has-focus-visible:ring-focus has-disabled:cursor-default has-disabled:opacity-50";

const REST_EYE = {
  open: 1,
  smile: 0,
  slant: 0,
  focus: 0,
  scale: 1,
  squash: 0,
  dx: 0,
  dy: 0,
  px: 0,
  py: 0,
  spin: 0,
  detail: 1,
};
const REST_FRAME: RigFrame = {
  pose: { l: REST_EYE, r: REST_EYE, pupil: 1, spacing: 0, tilt: 0 },
  blinkL: 0,
  blinkR: 0,
  gaze: { x: 0, y: 0 },
  follow: { x: 0, y: 0 },
  body: { x: 0, y: 0, rot: 0, sx: 1, sy: 1 },
  turn: { yaw: 0, pitch: 0, lean: 0 },
};

/**
 * How long a character keeps its clock running after it stops working, or after a one-shot such as
 * `success` lands, so the pose it moves to (a state's pose takes about half a second,
 * docs/states.md) is reached before it pauses rather than frozen halfway.
 */
const LANDING_MS = 800;

/**
 * Renders a Team Bot as a live 3D character via `@concors/supervisor-character`.
 * When `working` is true, the character acts the `thinking` state with body motion; otherwise it
 * sits still (for compact sidebar/message marks) or gently idles (for large hero/details avatars).
 * Each new `glance` makes a still mark play Attentive's entrance once (the eyes pop open and look
 * towards the pointer, the body still), ease back to idle and stop again; reduced motion skips it.
 *
 * A still character is paused, but only once it has finished what it was doing: when its work
 * ends, and while a `success` plays (a reply's first words), it runs on until the face has played
 * and settled to idle (`onSettle`), then a moment more for the pose to land.
 */
export function TeamBotCharacterMark({
  name,
  appearance: stored,
  size,
  working = false,
  animate = false,
  glance = 0,
  state,
}: {
  name: string;
  appearance?: Record<string, unknown> | null | undefined;
  size: number;
  working?: boolean;
  animate?: boolean;
  glance?: number | undefined;
  /** What it acts, when there is more to say than working or not (a personal bot's turn). */
  state?: CharacterState | undefined;
}) {
  const reduced = useReducedMotion();
  const appearance = useMemo(() => resolveBotAppearance(name, stored), [name, stored]);
  const glancing = useGlance(glance, !reduced && !working && !animate);
  const running = working || animate;
  // Each request for the clock to run on a moment (work ending, a one-shot landing), and the last
  // one that has run out.
  const [landing, setLanding] = useState(0);
  const [landed, setLanded] = useState(0);
  const [wasRunning, setWasRunning] = useState(running);
  if (wasRunning !== running) {
    setWasRunning(running);
    if (!running) setLanding((n) => n + 1);
  }
  // A success that has not played yet holds the clock until it settles.
  const [shownState, setShownState] = useState(state);
  const [played, setPlayed] = useState(false);
  if (shownState !== state) {
    setShownState(state);
    setPlayed(false);
  }
  useEffect(() => {
    if (landing === landed) return;
    const timer = window.setTimeout(() => setLanded(landing), LANDING_MS);
    return () => window.clearTimeout(timer);
  }, [landing, landed]);
  const finishing = landing !== landed || (state === "success" && !played);
  // Once it has worked, its body keeps moving until the clock stops: turned off, it would snap to
  // rest in one frame (a drop of a pixel or two at 24, mid-hop when a short reply is stored), while
  // the pause that follows its landing holds whatever pose it is in.
  const [moved, setMoved] = useState(working);
  if (working && !moved) setMoved(true);

  // Retain the saved body, face and palette even on machines without WebGL.
  const still = () => (
    <span className={cn("inline-flex", working && "team-bot-working-body")}>
      <BodyGlyph
        shape={defaultRegistry.bodies.get(appearance.body) ?? supervisorBody}
        face={defaultRegistry.faces.get(appearance.face)}
        color={paletteColor(appearance.palette)}
        size={size}
      />
    </span>
  );
  if (size < CHARACTER_MIN || !canDrawCharacter()) return still();

  return (
    <SupervisorCharacter
      appearance={appearance}
      state={state ?? (working ? "thinking" : glancing === "look" ? "attentive" : "idle")}
      size={size}
      label=""
      bodyMotion={moved && !reduced}
      furMotion={false}
      brushing={false}
      // Let go of as a glance settles, so the eyes come to rest straight ahead.
      cursorTracking={(animate || glancing === "look") && !working && !reduced}
      paused={reduced || (!running && !finishing && !glancing)}
      onSettle={() => {
        setPlayed(true);
        setLanding((n) => n + 1);
      }}
      renderUnavailable={still}
    />
  );
}

// Attentive's entrance, then idle's ease back to rest (the character's own timings, states.md).
const GLANCE_LOOK = 1140;
const GLANCE_SETTLE = 400;

/** "look", then "settle", then null again, once for each new `glance` while `allowed`. */
function useGlance(glance: number, allowed: boolean) {
  // How far the latest glance has got; a glance it has not reached yet is still looking. A face
  // that mounts after a glance (the launcher back, a bot new to the stack) starts past it.
  const [reached, setReached] = useState<{ glance: number; at: "settle" | "done" }>(() => ({
    glance,
    at: "done",
  }));
  const born = useRef(glance);
  useEffect(() => {
    if (!glance || glance === born.current) return;
    const settle = setTimeout(() => setReached({ glance, at: "settle" }), GLANCE_LOOK);
    const done = setTimeout(() => setReached({ glance, at: "done" }), GLANCE_LOOK + GLANCE_SETTLE);
    return () => {
      clearTimeout(settle);
      clearTimeout(done);
    };
  }, [glance]);
  if (!allowed || !glance) return null;
  if (reached.glance !== glance) return "look";
  return reached.at === "settle" ? "settle" : null;
}

function BodyGlyph({
  color,
  shape,
  face,
  size,
}: {
  color?: string;
  shape: BodyShapeDefinition;
  face?: FaceDefinition | undefined;
  size: number;
}) {
  const { path, box } = shape.outline;
  const { center, scale } = shape.face;
  const side = Math.max(box.w, box.h);
  const x = box.x + box.w / 2 - side / 2;
  const y = box.y + box.h / 2 - side / 2;
  return (
    <svg
      viewBox={`${x} ${y} ${side} ${side}`}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      overflow="visible"
      data-body-glyph={shape.id}
      data-face-glyph={face?.id}
    >
      <path
        d={path}
        transform={`translate(${box.x} ${box.y})`}
        fill={color ?? "currentColor"}
        fillOpacity={color ? 1 : GLYPH_OPACITY}
      />
      {face && (
        <g
          transform={`translate(${center.x} ${center.y}) scale(${scale}) translate(${-FACE_ORIGIN.x} ${-FACE_ORIGIN.y})`}
        >
          <RestingFace face={face} />
        </g>
      )}
    </svg>
  );
}

function RestingFace({ face }: { face: FaceDefinition }) {
  const ref = useRef<SVGGElement>(null);
  const uid = `team-bot-face-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group) return;
    const driver = face.create(group, uid);
    driver.apply(REST_FRAME);
    return () => driver.root.remove();
  }, [face, uid]);
  return <g ref={ref} />;
}

function ChoiceGroup({
  title,
  block,
  className,
  children,
}: {
  title: string;
  /** Under its title, the choices are a settings block of their own. */
  block: boolean;
  className?: string;
  children: (group: string) => ReactNode;
}) {
  const id = useId();
  if (block)
    return (
      <PageSection title={title}>
        <SettingsCard>
          <div role="radiogroup" aria-label={title} className={cn("p-ds-4", className)}>
            {children(`${id}-choice`)}
          </div>
        </SettingsCard>
      </PageSection>
    );
  return (
    <div role="radiogroup" aria-labelledby={`${id}-title`}>
      <div id={`${id}-title`} className="mb-ds-2 text-xs font-medium text-fg-secondary">
        {title}
      </div>
      <div className={className}>{children(`${id}-choice`)}</div>
    </div>
  );
}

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
 * Keeps the choice tiles on the body the big character already shows. The board builds a new body
 * for a moment, and tiles that switched at once would show a body it does not yet have.
 */
function useCharacterBoard(appearance: CharacterAppearance) {
  const [tileBody, setTileBodyState] = useState(appearance.body);
  const [slowBody, setSlowBody] = useState<string | null>(null);
  const [boardStatus, setBoardStatus] = useState<MaterialStatus>("loading");
  const wantedBody = useRef(appearance.body);
  useEffect(() => {
    wantedBody.current = appearance.body;
  }, [appearance.body]);

  const setTileBody = (body: string) => {
    setTileBodyState(body);
    setSlowBody(null);
  };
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
  return { onBoardStatus, bodyPending, pendingStyle, shownBody };
}

type Board = ReturnType<typeof useCharacterBoard>;

/** Body, Color, Material and Face, each a group of choices that change the character at once. */
function AppearanceChoices({
  appearance,
  board: { bodyPending, pendingStyle, shownBody },
  stacked,
  disabled,
  block = false,
  onChoose,
}: {
  appearance: CharacterAppearance;
  board: Board;
  stacked: boolean;
  /** Each group is a settings block, in a pane. */
  block?: boolean;
  disabled: boolean;
  onChoose: (patch: Partial<CharacterAppearance>) => void;
}) {
  const glyphSize = stacked && !block ? 44 : 40;
  const tileShape = defaultRegistry.bodies.get(shownBody) ?? supervisorBody;
  const materialLooks = useMemo(
    () => MATERIALS.map((material) => ({ ...appearance, body: shownBody, material: material.id })),
    [appearance, shownBody],
  );
  // In a pane every tile shows its size at rest, as in Add a bot's, so a selected one is no larger.
  const tile = cn(TILE, block && "border-transparent bg-fill-hover hover:bg-fill-control");
  const glyphGrid = block
    ? cn("grid gap-ds-2", stacked ? "grid-cols-4" : "grid-cols-6")
    : GLYPH_GRID;
  const groups = (
    <>
      <ChoiceGroup title="Body" block={block} className={glyphGrid}>
        {(group) =>
          BODIES.map((body) => (
            <ChoiceOption
              key={body.id}
              group={group}
              label={body.label}
              checked={appearance.body === body.id}
              disabled={disabled}
              onChoose={() => onChoose({ body: body.id })}
              className={cn(tile, "h-[56px]", GLYPH)}
            >
              <BodyGlyph shape={body} size={glyphSize} />
            </ChoiceOption>
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup
        title="Color"
        block={block}
        className={
          block
            ? "flex flex-wrap gap-ds-2"
            : stacked
              ? "grid grid-cols-6 justify-items-center"
              : "flex justify-between px-1"
        }
      >
        {(group) =>
          PALETTES.map((palette) => (
            <ChoiceOption
              key={palette.id}
              group={group}
              label={palette.label}
              checked={appearance.palette === palette.id}
              disabled={disabled}
              onChoose={() => onChoose({ palette: palette.id })}
              className="mobile-tap-target relative flex cursor-pointer items-center justify-center has-disabled:cursor-default has-disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                data-swatch=""
                className={cn(
                  "size-[22px] rounded-[50%] ring-offset-2 ring-offset-popover peer-checked:ring-1 peer-checked:ring-focus peer-focus-visible:ring-1 peer-focus-visible:ring-focus",
                  block && "ring-offset-surface-raised",
                )}
                style={{ background: paletteColor(palette.id) }}
              />
            </ChoiceOption>
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup
        title="Material"
        block={block}
        className={cn("grid grid-cols-3", block ? "gap-ds-2" : "gap-1.5")}
      >
        {(group) =>
          MATERIALS.map((material, index) => (
            <ChoiceOption
              key={material.id}
              group={group}
              label={material.label}
              checked={appearance.material === material.id}
              disabled={disabled}
              onChoose={() => onChoose({ material: material.id })}
              className={cn(tile, "h-[68px]")}
            >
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
      <ChoiceGroup title="Face" block={block} className={glyphGrid}>
        {(group) =>
          FACES.map((face) => (
            <ChoiceOption
              key={face.id}
              group={group}
              label={face.label}
              checked={appearance.face === face.id}
              disabled={disabled}
              onChoose={() => onChoose({ face: face.id })}
              className={cn(tile, "h-[56px]", GLYPH)}
            >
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
    </>
  );
  return block ? (
    <EvenTitleRows value>{groups}</EvenTitleRows>
  ) : (
    <div className="flex flex-col gap-4">{groups}</div>
  );
}

/** The big character on the board, with its name's colour behind `@name` where 3D cannot draw. */
function BoardCharacter({
  appearance,
  board,
  name,
  size,
  fallbackSize,
  className,
}: {
  appearance: CharacterAppearance;
  board: Board;
  name: string;
  size: number;
  fallbackSize: number;
  className?: string;
}) {
  return (
    <div
      data-body-pending={board.bodyPending ? "" : undefined}
      className={className}
      style={board.pendingStyle}
    >
      <SupervisorCharacter
        appearance={appearance}
        state="idle"
        size={size}
        label=""
        onMaterialStatus={board.onBoardStatus}
        renderUnavailable={() => (
          <div
            className="flex items-center justify-center rounded-full text-sm font-semibold text-white"
            style={{
              width: fallbackSize,
              height: fallbackSize,
              background: paletteColor(appearance.palette),
            }}
          >
            <span className="truncate">@{name}</span>
          </div>
        )}
      />
    </div>
  );
}

/**
 * Customize a Team Bot's 3D character: 12 bodies, 12 color palettes, 3 materials (Flat, Glass,
 * Fur), and 9 faces with live preview (ported from Dekid's BotDialog).
 */
export function TeamBotCustomizeDialog({
  botName,
  initialAppearance: stored,
  onSave,
  onClose,
}: {
  botName: string;
  initialAppearance?: Record<string, unknown> | null | undefined;
  onSave: (appearance: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}) {
  const pane = useContext(BotSettingsInPane);
  const { stacked: narrow, compact } = useStacked();
  // A pane has no room for the character beside its choices, only above them.
  const stacked = narrow || !!pane;
  const initialAppearance = useMemo(() => resolveBotAppearance(botName, stored), [botName, stored]);
  const [appearance, setAppearance] = useState<CharacterAppearance>(initialAppearance);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const board = useCharacterBoard(appearance);
  const form = useId();
  const choices = useRef<HTMLDivElement>(null);

  const changed = !stored || !sameAppearance(appearance, initialAppearance);
  const ready = changed && !pending;
  const choose = (patch: Partial<CharacterAppearance>) =>
    setAppearance((current) => ({ ...current, ...patch }));

  const submitButton = (
    <Button
      type="submit"
      form={form}
      size={stacked ? "lg" : "xl"}
      disabled={!ready}
      // In a pane the disabled fill is the pane's own colour in light, as for Save.
      className={cn(compact && "w-full", pane && "disabled:bg-fill-control")}
    >
      {pending ? "Saving…" : "Save character"}
    </Button>
  );
  const errorMessage = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );

  const boardView = stacked ? (
    <div
      data-bot-board=""
      className="flex max-h-[140px] min-w-0 shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-muted/50 p-2"
    >
      <BoardCharacter
        appearance={appearance}
        board={board}
        name={botName}
        size={72}
        fallbackSize={72}
      />
      <div className="max-w-full truncate text-sm font-semibold">{botName}</div>
    </div>
  ) : (
    <div
      data-bot-board=""
      className="flex min-h-0 min-w-0 flex-col items-center gap-4 rounded-lg bg-muted/50 p-6"
    >
      <BoardCharacter
        appearance={appearance}
        board={board}
        name={botName}
        size={200}
        fallbackSize={120}
        className="flex min-h-0 w-full flex-1 items-center justify-center"
      />
      <div className="max-w-full truncate text-base font-semibold">{botName}</div>
      {errorMessage}
      {submitButton}
    </div>
  );

  const groups = (
    <AppearanceChoices
      appearance={appearance}
      board={board}
      stacked={narrow}
      disabled={pending}
      block={!!pane}
      onChoose={choose}
    />
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setPending(true);
    setError(null);
    void onSave(appearance as unknown as Record<string, unknown>)
      .then(onClose)
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not save character"),
      )
      .finally(() => setPending(false));
  };
  if (pane)
    return (
      <BotSettingsSubView
        title="Customize character"
        busy={pending}
        scroll={false}
        error={error ?? undefined}
        footer={submitButton}
        onBack={onClose}
      >
        <form id={form} className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
          {/* The settings' own header, without what customizes it. Only the choices scroll. */}
          <BotHeaderLayout name={botName}>
            <div data-bot-board="">
              <BoardCharacter
                appearance={appearance}
                board={board}
                name={botName}
                size={72}
                fallbackSize={72}
                className="inline-flex size-[72px] contain-layout"
              />
            </div>
          </BotHeaderLayout>
          <BotSettingsScroll scroller={choices} className="flex-1">
            <div
              ref={choices}
              className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-ds-5 pb-ds-5"
            >
              {groups}
            </div>
          </BotSettingsScroll>
        </form>
      </BotSettingsSubView>
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        data-team-bot-customize=""
        className={cn("overflow-hidden", !stacked && "max-w-[820px] p-2")}
        aria-describedby={undefined}
        showCloseButton={!pending}
      >
        <form
          id={form}
          className={cn(
            stacked
              ? "flex min-h-0 flex-1 flex-col"
              : "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px]",
          )}
          onSubmit={submit}
        >
          {stacked ? (
            <>
              <DialogHeader className="mb-4">
                <DialogTitle>Customize {botName}</DialogTitle>
              </DialogHeader>
              {boardView}
              <DialogBody className="-mx-1 mt-4 flex-1 px-1">
                <div className="flex flex-col gap-5 pb-5">
                  {errorMessage}
                  {groups}
                </div>
              </DialogBody>
              <DialogFooter className="mt-0!">{submitButton}</DialogFooter>
            </>
          ) : (
            <>
              {boardView}
              <div className="flex min-h-0 min-w-0 flex-col gap-4 py-4 pr-4 pl-6">
                <DialogHeader>
                  <DialogTitle>Customize {botName}</DialogTitle>
                </DialogHeader>
                <DialogBody className="-m-1 flex-1 p-1">{groups}</DialogBody>
              </div>
            </>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

const TEMPLATES = [
  {
    name: "Custom",
    look: 0,
    summary: "Give your bot a job in your first message.",
    prompt: "Help me prepare for standup.",
    reply: "Send me your notes. I’ll organize them into progress, blockers and decisions.",
  },
  {
    name: "Engineer",
    look: 4,
    summary: "Turn a ticket into working code and tests.",
    prompt: "Fix the double charge at checkout.",
    reply: "I’ll reproduce it with two quick clicks, fix the duplicate request and add a test.",
  },
  {
    name: "Designer",
    look: 3,
    summary: "Review a flow and improve its layout, interactions and copy.",
    prompt: "How could we simplify signup?",
    reply:
      "Ask for an email first. Move team invites to the project screen, where there’s something to share.",
  },
  {
    name: "Reviewer",
    look: 0,
    summary: "Spot bugs, missing tests and regressions in pull requests.",
    prompt: "Review the billing change.",
    reply:
      "The test assumes every month has 30 days. Add a February case and one that crosses into a new year.",
  },
  {
    name: "Writer",
    look: 2,
    summary: "Turn notes into drafts, release notes or announcements in your voice.",
    prompt: "Summarize the latest fixes.",
    reply:
      "Checkout now applies coupons correctly on the last day of the month. We also fixed the discount shown on receipts.",
  },
  {
    name: "Researcher",
    look: 5,
    summary: "Compare options, verify claims and summarize the evidence with links to sources.",
    prompt: "Compare two search providers.",
    reply:
      "I’ll check pricing and indexing limits against each provider’s docs and link the sources.",
  },
] as const;

// Give each shape its own starting look. An explicit face, colour or material survives shape changes.
const LOOKS = (
  [
    ["supervisor", "blue", "face-pleading"],
    ["twin-capsule", "pink", "face-cheeky"],
    ["clover", "lime", "face-01"],
    ["dome", "violet", "face-02"],
    ["bear", "yellow", "face-04"],
    ["pebble", "green", "face-goofy"],
    ["ghost", "red", "face-03"],
    ["tufts", "olive", "face-pleading"],
    ["flame", "orange", "face-05"],
    ["quatrefoil", "terracotta", "face-starry"],
    ["bomb", "sky", "face-03"],
    ["spark", "stone", "face-01"],
  ] as const
).map(([body, palette, face]) => ({
  ...DEFAULT_APPEARANCE,
  body,
  palette,
  face,
}));
type Template = (typeof TEMPLATES)[number];
const initialLook = (template: Template) => LOOKS[template.look] ?? DEFAULT_APPEARANCE;

/** Three of the bots a person can make, the middle one in front: what an empty Bots panel shows. */
export function BotTrio() {
  return (
    <span className="flex items-end gap-ds-2">
      {([1, 0, 4] as const).map((look, at) => (
        <TeamBotCharacterMark
          key={look}
          name={"bot-" + look}
          appearance={LOOKS[look]}
          size={at === 1 ? 96 : 56}
          animate={at === 1}
        />
      ))}
    </span>
  );
}

function glyph(look: CharacterAppearance, size = 32) {
  return (
    <BodyGlyph
      size={size}
      shape={defaultRegistry.bodies.get(look.body) ?? supervisorBody}
      face={defaultRegistry.faces.get(look.face)}
      color={paletteColor(look.palette)}
    />
  );
}

function AvatarBuilder({
  chosen,
  disabled,
  choose,
  overrides,
  setOverrides,
}: {
  chosen: CharacterAppearance;
  disabled: boolean;
  choose: (appearance: CharacterAppearance) => void;
  /** The colour, face and material picked by hand; the caller holds them so they outlive the grid. */
  overrides: Partial<CharacterAppearance>;
  setOverrides: (overrides: Partial<CharacterAppearance>) => void;
}) {
  const [tab, setTab] = useState("Shape");
  const look = chosen;
  const patch = (changes: Partial<CharacterAppearance>) => {
    setOverrides({ ...overrides, ...changes });
    choose({ ...look, ...changes });
  };
  const tile = (label: string, selected: boolean, children: ReactNode, select: () => void) => (
    <button
      key={label}
      type="button"
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={selected}
      onClick={select}
      className={cn(
        "flex min-w-0 cursor-pointer items-center justify-center rounded-ds-sm border border-transparent bg-fill-hover outline-none hover:bg-fill-control focus-visible:ring-1 focus-visible:ring-focus disabled:cursor-default aria-pressed:border-fg-primary aria-pressed:bg-fill-active [&_svg]:max-w-full",
        tab === "Material" ? "flex-col gap-ds-1 py-ds-2 text-xs" : "h-(--ds-size-touch)",
      )}
    >
      {children}
    </button>
  );
  return (
    <section className="min-w-0">
      <SegmentedControl
        aria-label="Customize avatar"
        className="grid min-h-(--ds-size-control-lg) w-full"
        value={tab}
        onValueChange={setTab}
        disabled={disabled}
        options={["Shape", "Face", "Material"].map((value) => ({ value, label: value }))}
      />
      <div
        role="group"
        aria-label={tab + " choices"}
        className={cn(
          "my-ds-3 grid min-h-[calc(2*var(--ds-size-touch)+var(--ds-space-2))] gap-ds-2 max-sm:gap-ds-1",
          tab === "Material" ? "grid-cols-3" : "grid-cols-6",
        )}
      >
        {tab === "Shape"
          ? LOOKS.map((base) => {
              const next = { ...base, ...overrides };
              return tile(
                defaultRegistry.bodies.get(base.body)?.label ?? base.body,
                chosen.body === base.body,
                glyph(next),
                () => choose(next),
              );
            })
          : tab === "Face"
            ? FACES.map((face) =>
                tile(face.label, chosen.face === face.id, glyph({ ...look, face: face.id }), () =>
                  patch({ face: face.id }),
                ),
              )
            : MATERIALS.map((material) =>
                tile(
                  material.label,
                  chosen.material === material.id,
                  <>
                    <TeamBotCharacterMark
                      name="bot"
                      appearance={{ ...look, material: material.id }}
                      size={50}
                    />
                    <span>{material.label}</span>
                  </>,
                  () => patch({ material: material.id }),
                ),
              )}
      </div>
      <div
        role="group"
        aria-label="Color"
        className="grid grid-cols-12 max-[380px]:grid-cols-6 pointer-coarse:grid-cols-6"
      >
        {PALETTES.map((palette) => (
          <button
            key={palette.id}
            type="button"
            disabled={disabled}
            aria-label={palette.label}
            title={palette.label}
            aria-pressed={chosen.palette === palette.id}
            onClick={() => patch({ palette: palette.id })}
            className="group grid h-(--ds-size-control) cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-focus disabled:cursor-default pointer-coarse:h-(--ds-size-touch)"
          >
            <span
              className="size-ds-5 rounded-full outline-offset-2 group-hover:outline-1 group-aria-pressed:outline-1 max-sm:size-ds-4"
              style={{ backgroundColor: paletteColor(palette.id) }}
            />
          </button>
        ))}
      </div>
    </section>
  );
}

function ChoiceRow({
  name,
  icon,
  summary,
  selected,
  disabled,
  onSelect,
}: {
  name: string;
  icon: ReactNode;
  summary?: string;
  selected?: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
      className="flex min-h-(--ds-size-touch) min-w-0 cursor-pointer items-center gap-ds-2 rounded-ds-md bg-fill-control px-ds-2 py-ds-3 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-default aria-pressed:bg-fill-active aria-pressed:ring-1 aria-pressed:ring-border-field aria-pressed:ring-inset"
    >
      <span className="grid shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 font-medium wrap-anywhere">
        {name}
        {summary && (
          <span className="mt-ds-1 block text-xs font-normal text-fg-secondary">{summary}</span>
        )}
      </span>
      {selected === undefined && (
        <ChevronRight aria-hidden className="ml-auto size-ds-icon-sm shrink-0 text-fg-secondary" />
      )}
      {selected && <Check aria-hidden className="ml-auto size-ds-icon-sm shrink-0" />}
    </button>
  );
}

function SampleChat({ template }: { template: Template }) {
  return (
    <div className="mt-ds-4 flex w-full flex-col gap-ds-2 text-left text-ui">
      <p className="max-w-11/12 self-end rounded-ds-lg rounded-br-ds-sm bg-fill-active px-ds-3 py-ds-2">
        {template.prompt}
      </p>
      <p className="max-w-11/12 self-start rounded-ds-lg rounded-bl-ds-sm bg-surface-raised px-ds-3 py-ds-2">
        {template.reply}
      </p>
    </div>
  );
}

/**
 * Text that is edited where it stands: it looks like the text of the other templates, and only the
 * caret says it is being typed. An unseen copy of the text sizes it, so it stays centred and grows
 * by the line. The pencil hangs outside, so it does not push the text off centre.
 */
function EditableText({
  text,
  className,
  children,
}: {
  text: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("group/edit relative grid max-w-full min-w-0", className)}>
      <span
        aria-hidden="true"
        className="invisible max-h-30 min-w-ds-2 overflow-hidden wrap-anywhere whitespace-pre-wrap [grid-area:1/1]"
      >
        {text.endsWith("\n") ? text + " " : text}
      </span>
      {children}
      {/* For the mouse: the text itself is what a keyboard or screen reader reaches. */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        // On the press, not the click: the caret is there at once, at the end of the text.
        onMouseDown={(event) => {
          event.preventDefault();
          const field = event.currentTarget.parentElement?.querySelector<
            HTMLInputElement | HTMLTextAreaElement
          >("input, textarea");
          field?.focus();
          field?.setSelectionRange(field.value.length, field.value.length);
        }}
        className="absolute top-0 left-full flex h-ds-6 cursor-pointer items-center px-ds-2 text-fg-tertiary group-focus-within/edit:invisible group-hover/edit:text-fg-primary"
      >
        <Pencil className="size-ds-icon-xs" />
      </button>
    </div>
  );
}

const INSTRUCTIONS_HINT = "Tell it what to do in every chat.";
const editable =
  "absolute inset-0 size-full resize-none cursor-text border-0 bg-transparent p-0 text-center outline-none placeholder:text-fg-tertiary";

export function NewBotStudio({
  title,
  description,
  taken,
  external,
  action,
  runtimeSummary,
  servicePreview,
  confirmation,
  kind,
  providers,
  onProvider,
  setup,
  error,
  busy,
  canCreate,
  onAppearance,
  onSubmit,
  onClose,
}: {
  title: string;
  description: ReactNode;
  /** Names already in use, so a role picked twice gets a name of its own. */
  taken: readonly string[];
  /** The provider's name for a bot that connects to one: it has no template to pick. */
  external?: string | undefined;
  /** Replaces the submit label and its hint, for a connection that is not one click. */
  /** `waiting` holds the action back until the person has done what the hint asks. */
  action?: { label?: string; hint: string; waiting?: boolean; inline?: boolean } | undefined;
  runtimeSummary?: ReactNode;
  servicePreview?: { description: string; hint: string } | undefined;
  confirmation?: ReactNode;
  /** The choice between a template bot and a connected one, shown above the templates. */
  kind?: ReactNode;
  /** The bots that can be connected, listed where the templates are. */
  providers?:
    | {
        value: string;
        label: string;
        icon: ComponentType<{ className?: string }>;
        summary: string;
        selected: boolean;
      }[]
    | undefined;
  onProvider?: ((value: string) => void) | undefined;
  setup: ReactNode;
  error: string;
  busy: boolean;
  canCreate: boolean;
  onAppearance: (appearance: Record<string, unknown> | null) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const { stacked } = useStacked();
  const [step, setStep] = useState<"pick" | "settings" | "avatar" | "connect">("pick");
  const [template, setTemplate] = useState<Template>(TEMPLATES[1]);
  const [design, setDesign] = useState<{
    look: CharacterAppearance;
    overrides: Partial<CharacterAppearance>;
  } | null>(null);
  const chosen = design?.look ?? initialLook(template);
  const [draft, setDraft] = useState(chosen);
  const [overrides, setOverrides] = useState<Partial<CharacterAppearance>>({});
  const selected = providers?.find((provider) => provider.selected);
  const mark = providerMark({ mark: selected?.value });
  const service = selected?.label ?? external;
  const custom = !external && template.name === "Custom";
  // Kept here, so what was typed survives the avatar and settings pages and another template.
  const [customName, setCustomName] = useState<string | null>(null);
  const [customInstructions, setCustomInstructions] = useState("");
  const freeName = freeBotName(external ?? (custom ? "bot" : template.name.toLowerCase()), taken);
  const handle = custom ? (customName ?? freeName) : freeName;
  const picking = step === "pick";
  const editing = custom && step !== "avatar" && (!stacked || picking);
  const configuring = step === "settings";
  const avatar = step === "avatar";
  const ready = canCreate && !busy && !action?.waiting && (external ? step === "connect" : picking);
  const heading = picking
    ? title
    : configuring
      ? "Bot settings"
      : avatar
        ? "Edit avatar"
        : "Connect " + service;
  const summaryId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const previous = useRef(step);
  useLayoutEffect(() => {
    if (previous.current !== step) {
      previous.current = step;
      panel.current?.focus({ preventScroll: true });
      if (panel.current) panel.current.scrollTop = 0;
    }
  }, [step]);
  useEffect(() => {
    onAppearance({ ...chosen });
  }, [chosen, onAppearance]);

  const character = (
    <TeamBotCharacterMark
      name={handle}
      appearance={{ ...(external ? DEFAULT_APPEARANCE : avatar ? draft : chosen) }}
      size={stacked ? (avatar ? 96 : 72) : avatar ? 146 : 120}
      animate
    />
  );
  const preview = (
    <section
      data-bot-board=""
      aria-live={editing ? "off" : "polite"}
      className={cn(
        twoPane.well,
        "items-center justify-center-safe text-center",
        stacked
          ? "shrink-0 gap-ds-1 p-ds-3"
          : cn(twoPane.wellPlace, "gap-ds-2 overflow-y-auto p-ds-6"),
        // Starts where the other templates' centred text does, so only what is under the
        // instructions moves as they grow by a line.
        editing && !stacked && "justify-start pt-[calc(2*var(--ds-space-12))]",
      )}
    >
      {picking && !external ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Edit avatar"
              disabled={busy || !!confirmation}
              className="group relative grid shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-default"
              onClick={() => {
                setDraft(chosen);
                setOverrides(design?.overrides ?? {});
                setStep("avatar");
              }}
            >
              {character}
              <span className="absolute right-ds-1 bottom-ds-1 grid size-ds-8 place-items-center rounded-full border border-border-default bg-surface-raised shadow-(--ds-shadow-floating) max-sm:right-0 max-sm:bottom-0 max-sm:size-ds-6">
                <Pencil aria-hidden className="size-ds-icon-sm" />
              </span>
            </button>
          </TooltipTrigger>
          <TooltipContent>Edit avatar</TooltipContent>
        </Tooltip>
      ) : mark && !picking ? (
        <ProviderMark provider={mark} size={stacked ? 40 : 56} className="bg-surface-raised" />
      ) : (
        character
      )}
      {editing ? (
        <>
          <EditableText text={handle || "Name"} className="text-lg font-medium">
            <input
              required
              aria-label="Name"
              name="name"
              className={editable}
              value={handle}
              ref={(input) =>
                input?.setCustomValidity(
                  taken.some((name) => name.toLowerCase() === handle.trim().toLowerCase())
                    ? "A bot already has this name."
                    : "",
                )
              }
              onChange={(event) => setCustomName(event.currentTarget.value)}
              placeholder="Name"
              maxLength={31}
              pattern="[a-zA-Z][a-zA-Z0-9_\-]*"
              title="Start with a letter. Use letters, numbers, underscores or hyphens."
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
            />
          </EditableText>
          <InlineError name="name" />
        </>
      ) : (
        <h3 className="text-lg font-medium">
          {external && picking ? "Connect your bots" : (service ?? template.name)}
        </h3>
      )}
      {external && picking ? (
        <p className="text-ui text-fg-secondary">
          Keep your existing service and message your bot in Concors.
        </p>
      ) : (
        !avatar &&
        (external ? (
          <>
            <p className="text-ui text-fg-secondary">
              {servicePreview?.description ?? selected?.summary}
            </p>
            {selected && (
              <div className="my-ds-4 flex items-center gap-ds-3 text-xs [&_span>svg]:size-(--ds-size-touch) [&_span>svg]:rounded-ds-md [&_span>svg]:bg-fill-control [&_span>svg]:p-ds-2">
                <span className="grid justify-items-center gap-ds-2">
                  <User />
                  You
                </span>
                <ArrowRight className="size-ds-icon-sm" />
                <span className="grid justify-items-center gap-ds-2">
                  <MessageSquare />
                  Concors
                </span>
                <ArrowRight className="size-ds-icon-sm" />
                <span className="grid justify-items-center gap-ds-2">
                  <selected.icon />
                  {service}
                </span>
              </div>
            )}
            {servicePreview && (
              <p className="max-w-64 text-ui text-fg-secondary">{servicePreview.hint}</p>
            )}
          </>
        ) : (
          <>
            {editing ? (
              <EditableText
                text={customInstructions || INSTRUCTIONS_HINT}
                className="text-ui text-fg-secondary"
              >
                <textarea
                  aria-label="Instructions"
                  name="instructions"
                  className={editable}
                  value={customInstructions}
                  onChange={(event) => setCustomInstructions(event.currentTarget.value)}
                  placeholder={INSTRUCTIONS_HINT}
                  maxLength={1800}
                  disabled={busy}
                />
              </EditableText>
            ) : (
              <p className="text-ui text-fg-secondary">{template.summary}</p>
            )}
            <SampleChat template={template} />
          </>
        ))
      )}
    </section>
  );
  const picker = (
    <>
      {kind}
      <h3 className="mb-ds-2 text-ui text-fg-secondary">
        {external ? "Choose a service" : "Choose a template"}
      </h3>
      <div
        role="group"
        aria-label={external ? "Your bot" : "Templates"}
        className={cn(
          "grid gap-ds-2 p-px",
          external
            ? "grid-cols-1"
            : "grid-cols-2 max-[360px]:grid-cols-1 max-sm:[&>button]:gap-ds-1 max-sm:[&>button]:px-ds-1",
        )}
      >
        {external
          ? providers?.map(({ value, label, icon: Icon, summary }) => (
              <ChoiceRow
                key={value}
                name={label}
                icon={<Icon className="size-ds-6" />}
                summary={summary}
                disabled={busy || !!confirmation}
                onSelect={() => {
                  onProvider?.(value);
                  setStep("connect");
                }}
              />
            ))
          : TEMPLATES.map((item) => (
              <ChoiceRow
                key={item.name}
                name={item.name}
                icon={
                  item.name === "Custom" ? (
                    <Plus className="size-ds-icon-lg" />
                  ) : (
                    glyph(item === template ? chosen : initialLook(item), 24)
                  )
                }
                selected={item === template}
                disabled={busy}
                onSelect={() => setTemplate(item)}
              />
            ))}
      </div>
    </>
  );
  const controls = (
    <div
      ref={panel}
      tabIndex={-1}
      className={cn(
        "min-w-0 outline-none",
        stacked ? "shrink-0" : "min-h-0 flex-1 overflow-y-auto px-ds-5 pt-ds-5",
      )}
    >
      <DialogHeader className="mb-ds-5">
        {!picking && (
          <Button
            type="button"
            variant="ghost"
            className="mb-ds-1 self-start text-fg-secondary"
            disabled={busy || !!confirmation}
            onClick={() => setStep("pick")}
          >
            <ArrowLeft />
            {avatar ? "Back to bot setup" : "Back"}
          </Button>
        )}
        <DialogTitle className="text-xl">{heading}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
      </DialogHeader>
      {picking ? (
        picker
      ) : avatar ? (
        <AvatarBuilder
          chosen={draft}
          disabled={busy}
          overrides={overrides}
          setOverrides={setOverrides}
          choose={setDraft}
        />
      ) : (
        setup
      )}
    </div>
  );
  const footer = (
    <div className={cn("flex shrink-0 flex-col gap-ds-3", !stacked && "min-w-0 px-ds-5 pb-ds-5")}>
      {confirmation}
      {picking && !external && runtimeSummary && (
        <button
          type="button"
          aria-label="Bot settings"
          aria-describedby={summaryId}
          disabled={busy || !!confirmation}
          onClick={() => setStep("settings")}
          className="flex w-full cursor-pointer items-center gap-ds-2 rounded-ds-sm p-ds-2 text-left text-ui text-fg-secondary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
        >
          <span id={summaryId} className="flex min-w-0 items-center gap-ds-2">
            {runtimeSummary}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-ds-1 text-xs font-medium text-fg-secondary">
            Bot settings <ChevronRight aria-hidden className="size-ds-icon-sm" />
          </span>
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs wrap-anywhere text-status-danger">
          {error}
        </p>
      )}
      {step === "connect" && action?.hint && (
        <span aria-live="polite" className="text-xs text-fg-secondary">
          {action.hint}
        </span>
      )}
      {avatar ? (
        <Button
          key="use"
          type="button"
          size="xl"
          disabled={busy}
          onClick={() => {
            setDesign({ look: draft, overrides });
            setStep("pick");
          }}
        >
          Use avatar
        </Button>
      ) : configuring ? (
        <Button
          key="done"
          type="button"
          size="xl"
          disabled={busy || !!confirmation}
          onClick={() => setStep("pick")}
        >
          Done
        </Button>
      ) : (
        !(picking && external) &&
        !action?.inline && (
          <Button key="submit" type="submit" size="xl" disabled={!ready}>
            {action?.label ??
              (external
                ? busy
                  ? "Connecting…"
                  : "Connect bot"
                : busy
                  ? "Creating…"
                  : "Create bot")}
          </Button>
        )
      )}
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        data-new-bot=""
        onEscapeKeyDown={(event) => {
          if (avatar) {
            event.preventDefault();
            setStep("pick");
          }
        }}
        className={twoPane.content(stacked)}
        showCloseButton={!busy}
      >
        <InlineErrorForm
          className={twoPane.body(stacked)}
          onSubmit={(event) => {
            if (!ready) {
              event.preventDefault();
              return;
            }
            onSubmit(event);
          }}
        >
          {!editing && <input type="hidden" name="name" value={handle} />}
          <input type="hidden" name="template" value={external ? "" : template.name} />
          <div
            key={step}
            className={stacked ? "flex min-h-0 flex-col gap-ds-3 overflow-y-auto" : "contents"}
          >
            {stacked ? controls : <EdgeFade scroller={panel}>{controls}</EdgeFade>}
            {(!stacked || picking || avatar) && preview}
          </div>
          {footer}
        </InlineErrorForm>
      </DialogContent>
    </Dialog>
  );
}

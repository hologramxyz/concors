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
import { Check, Code, GitPullRequest, Palette, Pencil, Search, Sparkles } from "lucide-react";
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
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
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
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InlineError, InlineErrorForm } from "@/components/ui/inline-errors";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  CHARACTER_MIN,
  canDrawCharacter,
  drawsCharacterSlowly,
  useMediaQuery,
  useReducedMotion,
} from "./bot-character-support";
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
      bodyMotion={moved && !reduced && !drawsCharacterSlowly()}
      furMotion={false}
      brushing={false}
      cursorTracking={(animate || !!glancing) && !working && !reduced}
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

/** Body, Color, Material and Face, each a row of choices that change the character at once. */
function AppearanceChoices({
  appearance,
  board: { bodyPending, pendingStyle, shownBody },
  stacked,
  disabled,
  onChoose,
}: {
  appearance: CharacterAppearance;
  board: Board;
  stacked: boolean;
  disabled: boolean;
  onChoose: (patch: Partial<CharacterAppearance>) => void;
}) {
  const glyphSize = stacked ? 44 : 40;
  const tileShape = defaultRegistry.bodies.get(shownBody) ?? supervisorBody;
  const materialLooks = useMemo(
    () => MATERIALS.map((material) => ({ ...appearance, body: shownBody, material: material.id })),
    [appearance, shownBody],
  );
  return (
    <div className="flex flex-col gap-4">
      <ChoiceGroup title="Body" className={GLYPH_GRID}>
        {(group) =>
          BODIES.map((body) => (
            <ChoiceOption
              key={body.id}
              group={group}
              label={body.label}
              checked={appearance.body === body.id}
              disabled={disabled}
              onChoose={() => onChoose({ body: body.id })}
              className={cn(TILE, "h-[56px]", GLYPH)}
            >
              <BodyGlyph shape={body} size={glyphSize} />
            </ChoiceOption>
          ))
        }
      </ChoiceGroup>
      <ChoiceGroup
        title="Color"
        className={stacked ? "grid grid-cols-6 justify-items-center" : "flex justify-between px-1"}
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
                className="size-[22px] rounded-[50%] ring-offset-2 ring-offset-popover peer-checked:ring-1 peer-checked:ring-focus peer-focus-visible:ring-1 peer-focus-visible:ring-focus"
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
              disabled={disabled}
              onChoose={() => onChoose({ material: material.id })}
              className={cn(TILE, "h-[68px]")}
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
      <ChoiceGroup title="Face" className={GLYPH_GRID}>
        {(group) =>
          FACES.map((face) => (
            <ChoiceOption
              key={face.id}
              group={group}
              label={face.label}
              checked={appearance.face === face.id}
              disabled={disabled}
              onChoose={() => onChoose({ face: face.id })}
              className={cn(TILE, "h-[56px]", GLYPH)}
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
    </div>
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

/** Whether the dialog stacks its board above the choices: a phone, or a narrow window. */
function useStacked() {
  // The side-by-side layout needs a 400px control column plus room for the avatar.
  const narrow = useMediaQuery("(max-width: 719px)");
  const compact = useContext(CompactLayoutContext);
  return { stacked: compact || narrow, compact };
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
  const { stacked, compact } = useStacked();
  const initialAppearance = useMemo(() => resolveBotAppearance(botName, stored), [botName, stored]);
  const [appearance, setAppearance] = useState<CharacterAppearance>(initialAppearance);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const board = useCharacterBoard(appearance);

  const changed = !stored || !sameAppearance(appearance, initialAppearance);
  const ready = changed && !pending;
  const choose = (patch: Partial<CharacterAppearance>) =>
    setAppearance((current) => ({ ...current, ...patch }));

  const submitButton = (
    <Button
      type="submit"
      size={stacked ? "lg" : "xl"}
      disabled={!ready}
      className={cn(compact && "w-full")}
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
      <div className="max-w-full truncate text-sm font-semibold">@{botName}</div>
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
      <div className="max-w-full truncate text-base font-semibold">@{botName}</div>
      {errorMessage}
      {submitButton}
    </div>
  );

  const groups = (
    <AppearanceChoices
      appearance={appearance}
      board={board}
      stacked={stacked}
      disabled={pending}
      onChoose={choose}
    />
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
          className={cn(
            stacked
              ? "flex min-h-0 flex-1 flex-col"
              : "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px]",
          )}
          onSubmit={(event) => {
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
          }}
        >
          {stacked ? (
            <>
              <DialogHeader className="mb-4">
                <DialogTitle>Customize @{botName}</DialogTitle>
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
                  <DialogTitle>Customize @{botName}</DialogTitle>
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
  ["Custom", Sparkles, "Start with a blank bot. Tell it what to do in your first chat."],
  ["Engineer", Code, "Turn a ticket into working code and tests."],
  ["Designer", Palette, "Review a flow and suggest changes to layout, interactions, and copy."],
  ["Reviewer", GitPullRequest, "Spot bugs, missing tests, and regressions in pull requests."],
  ["Writer", Pencil, "Turn notes into drafts, release notes, or announcements in your voice."],
  [
    "Researcher",
    Search,
    "Compare options, verify claims, and summarize the evidence with links to sources.",
  ],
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
/** What New bot opens on: the first tile, in its own colour. */
const FIRST_LOOK = LOOKS[0] ?? null;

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
  stacked,
  choose,
  overrides,
  setOverrides,
}: {
  chosen: CharacterAppearance | null;
  disabled: boolean;
  stacked: boolean;
  choose: (appearance: CharacterAppearance) => void;
  /** The colour, face and material picked by hand; the caller holds them so they outlive the grid. */
  overrides: Partial<CharacterAppearance>;
  setOverrides: (overrides: Partial<CharacterAppearance>) => void;
}) {
  const [tab, setTab] = useState("Shape");
  const look = chosen ?? LOOKS[0] ?? DEFAULT_APPEARANCE;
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
    <section
      data-bot-board=""
      className="flex min-w-0 flex-col justify-between self-start rounded-ds-lg bg-fill-control p-ds-4 max-sm:p-ds-3 md:min-h-[448px]"
    >
      <h3 className="flex items-center justify-between text-base font-medium">
        Choose an avatar{" "}
        {chosen && <Check aria-label="Avatar selected" className="size-ds-icon-md" />}
      </h3>
      <button
        type="button"
        disabled={disabled}
        aria-label="Use this avatar"
        title="Use this avatar"
        onClick={() => choose(look)}
        className="mx-auto mt-ds-1 mb-ds-3 grid cursor-pointer place-items-center rounded-ds-lg outline-none focus-visible:ring-1 focus-visible:ring-focus disabled:cursor-default"
      >
        <TeamBotCharacterMark
          name="bot"
          appearance={{ ...look }}
          size={stacked ? 100 : 146}
          animate
        />
      </button>
      <SegmentedControl
        aria-label="Customize avatar"
        className="min-h-(--ds-size-control-lg) bg-surface-raised"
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
                chosen?.body === base.body,
                glyph(next),
                () => choose(next),
              );
            })
          : tab === "Face"
            ? FACES.map((face) =>
                tile(face.label, chosen?.face === face.id, glyph({ ...look, face: face.id }), () =>
                  patch({ face: face.id }),
                ),
              )
            : MATERIALS.map((material) =>
                tile(
                  material.label,
                  chosen?.material === material.id,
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
            aria-pressed={chosen?.palette === palette.id}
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

/** One choice in New bot's list (a template, or a bot to connect); the chosen one says what it is. */
function ChoiceRow({
  name,
  icon: Icon,
  summary,
  summaryId,
  selected,
  disabled,
  onSelect,
}: {
  name: string;
  icon: ComponentType<{ className?: string }>;
  summary: string;
  summaryId: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <div
      className={cn(
        "relative min-h-(--ds-size-touch) rounded-ds-md border px-ds-3 py-2.5 has-focus-visible:ring-1 has-focus-visible:ring-focus",
        selected
          ? "border-border-field bg-fill-control"
          : "border-border-default hover:bg-fill-hover",
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-expanded={selected}
        aria-describedby={selected ? summaryId : undefined}
        disabled={disabled}
        onClick={onSelect}
        className="flex w-full cursor-pointer items-center gap-ds-3 text-ui font-medium outline-none after:absolute after:inset-0 disabled:cursor-default"
      >
        <Icon className="size-ds-icon-md shrink-0 text-fg-secondary" />
        {name}
        <span
          aria-hidden="true"
          className={cn(
            "ml-auto grid size-ds-4 shrink-0 place-items-center rounded-full",
            selected ? "bg-action text-on-action" : "border border-border-field",
          )}
        >
          {selected && <Check className="size-ds-icon-xs" />}
        </span>
      </button>
      {selected && (
        <p id={summaryId} className="mx-(--ds-size-control) mt-ds-1 text-xs text-fg-secondary">
          {summary}
        </p>
      )}
    </div>
  );
}

export function NewBotStudio({
  title,
  description,
  taken,
  external,
  action,
  connects,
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
  /** Devin or Grok Bot can be picked instead of a template. */
  connects?: boolean;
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
  const summaryId = useId();
  const [template, setTemplate] = useState("");
  // It opens on the first avatar, chosen, as the preview shows it; only the template is left to pick.
  const [chosen, setChosen] = useState<CharacterAppearance | null>(() => FIRST_LOOK);
  const [overrides, setOverrides] = useState<Partial<CharacterAppearance>>({});
  const announce = useRef(onAppearance);
  useEffect(() => {
    if (FIRST_LOOK) announce.current({ ...FIRST_LOOK });
  }, []);
  // A connected bot is named after its provider: its role comes from there, not from a template.
  const handle = freeBotName(
    external ?? (template === "Custom" ? "bot" : template.toLowerCase()),
    taken,
  );
  const custom = !external && template === "Custom";
  const [customName, setCustomName] = useState<string | null>(null);
  const [instructions, setInstructions] = useState("");
  const name = customName ?? handle;
  const takenName =
    custom && taken.some((taken) => taken.toLowerCase() === name.trim().toLowerCase());
  const picked = !!external || !!template;
  // A connected bot wears its provider's mark, so there is no avatar to choose for it.
  const mark = external ? providerMark({ mark: providers?.find((p) => p.selected)?.value }) : null;
  const ready = !!chosen && picked && canCreate && !busy && !action?.waiting;
  const hint =
    !chosen && !picked
      ? "Choose an avatar and a template."
      : !chosen
        ? "Choose an avatar to continue."
        : !picked
          ? connects
            ? "Choose a template, or connect your bot."
            : "Choose a template or Custom."
          : !canCreate
            ? "Finish the access settings."
            : action
              ? action.hint
              : external
                ? "Connect @" + handle
                : "You can rename your bot and change models in chat.";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        data-new-bot=""
        className={cn("gap-0 overflow-hidden p-0", stacked ? "max-w-md" : "max-w-[796px]")}
        showCloseButton={!busy}
      >
        <InlineErrorForm
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            if (!ready) {
              event.preventDefault();
              return;
            }
            onSubmit(event);
          }}
        >
          {!custom && <input type="hidden" name="name" value={handle} />}
          <input type="hidden" name="template" value={external ? "" : template} />
          <DialogHeader className="shrink-0 px-ds-6 pt-ds-5 pb-ds-4">
            <DialogTitle className="text-xl">{title}</DialogTitle>
            <DialogDescription className="sr-only">{description}</DialogDescription>
          </DialogHeader>
          <div
            className={cn(
              "grid min-h-0 overflow-y-auto",
              stacked ? "grid-cols-1 gap-ds-4 px-ds-4" : "grid-cols-2 gap-ds-6 px-ds-6",
            )}
          >
            {mark ? (
              // No fixed height: it is as tall as the choices beside it, so a short form leaves no gap.
              <section
                data-bot-board=""
                className="grid place-items-center rounded-ds-lg bg-fill-control p-ds-4"
              >
                <ProviderMark
                  provider={mark}
                  size={stacked ? 100 : 146}
                  className="bg-surface-raised"
                />
              </section>
            ) : (
              <AvatarBuilder
                chosen={chosen}
                disabled={busy}
                stacked={stacked}
                overrides={overrides}
                setOverrides={setOverrides}
                choose={(look) => {
                  setChosen(look);
                  onAppearance({ ...look });
                }}
              />
            )}
            <section
              className={cn(
                "min-w-0 pt-ds-1",
                !stacked && "max-h-[min(524px,calc(100dvh-180px))] overflow-y-auto",
              )}
            >
              {kind}
              <h3 className="mb-ds-3 text-base font-medium">
                {external ? "Choose your bot" : "Choose a template"}
              </h3>
              <div
                role="group"
                aria-label={external ? "Your bot" : "Templates"}
                className="grid gap-1.5 p-px"
              >
                {external
                  ? providers?.map(({ value, label, icon: Icon, summary, selected }) => (
                      <ChoiceRow
                        key={value}
                        name={label}
                        icon={Icon}
                        summary={summary}
                        summaryId={summaryId}
                        selected={selected}
                        disabled={busy}
                        onSelect={() => onProvider?.(value)}
                      />
                    ))
                  : TEMPLATES.map(([name, Icon, summary]) => (
                      <ChoiceRow
                        key={name}
                        name={name}
                        icon={Icon}
                        summary={summary}
                        summaryId={summaryId}
                        selected={template === name}
                        disabled={busy}
                        onSelect={() => setTemplate(name)}
                      />
                    ))}
              </div>
              {custom && (
                <div className={cn(fieldStack, "mt-ds-3")}>
                  <Field label="Bot name" error={<InlineError name="name" />}>
                    <Input
                      name="name"
                      required
                      autoCapitalize="none"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={31}
                      pattern="[a-zA-Z][a-zA-Z0-9_\-]*"
                      title="Start with a letter. Use letters, numbers, underscores or hyphens."
                      value={name}
                      disabled={busy}
                      ref={(field) =>
                        field?.setCustomValidity(takenName ? "A bot already has this name." : "")
                      }
                      onChange={(event) => setCustomName(event.currentTarget.value)}
                    />
                  </Field>
                  <Field label="Instructions" optional>
                    <Textarea
                      name="instructions"
                      maxLength={1800}
                      rows={3}
                      disabled={busy}
                      value={instructions}
                      onChange={(event) => setInstructions(event.currentTarget.value)}
                      placeholder="What should this bot do in every chat?"
                    />
                  </Field>
                </div>
              )}
              {setup}
            </section>
          </div>
          {!action?.inline || error || hint ? (
            <div
              className={cn(
                // A long action label takes the row; its hint then sits above it, not squeezed beside.
                "flex shrink-0 flex-wrap items-center justify-between gap-ds-3",
                stacked ? "px-ds-4 py-ds-3" : "px-ds-6 py-ds-5",
              )}
            >
              {error ? (
                <p role="alert" className="text-xs wrap-anywhere text-status-danger">
                  {error}
                </p>
              ) : (
                <span aria-live="polite" className="min-w-[9rem] flex-1 text-xs text-fg-secondary">
                  {hint}
                </span>
              )}
              {!action?.inline && (
                <Button
                  type="submit"
                  className="ml-auto sm:min-w-[128px]"
                  size={stacked ? "lg" : "xl"}
                  disabled={!ready}
                >
                  {action?.label
                    ? action.label
                    : external
                      ? busy
                        ? "Connecting…"
                        : "Connect bot"
                      : busy
                        ? "Creating…"
                        : "Create bot"}
                </Button>
              )}
            </div>
          ) : (
            // The action sits in the form: the dialog still ends with its own edge.
            <div className={cn("shrink-0", stacked ? "h-ds-3" : "h-ds-5")} />
          )}
        </InlineErrorForm>
      </DialogContent>
    </Dialog>
  );
}

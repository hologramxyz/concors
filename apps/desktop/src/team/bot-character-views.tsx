// Lazy-loaded 3D character views for Team Bots (ported from Dekid's @concors/supervisor-character
// customization). Loaded only when a 3D character is drawn or customized so initial startup stays
// light without three.js.
import "@concors/supervisor-character/styles.css";
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "cn";
import {
  DEFAULT_APPEARANCE,
  SupervisorCharacter,
  defaultRegistry,
  sameAppearance,
  supervisorBody,
  validateAppearance,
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  CHARACTER_MIN,
  canDrawCharacter,
  useMediaQuery,
  useReducedMotion,
} from "./bot-character-support";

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
  "mobile-tap-target relative flex min-w-0 cursor-pointer items-center justify-center rounded-lg border transition-colors hover:bg-muted/70 motion-reduce:transition-none has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:cursor-default has-disabled:opacity-50";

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

function hashName(text: string): number {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(n);
}

function paletteColor(id: string): string {
  const base = defaultRegistry.palettes.get(id)?.base ?? [0, 0, 0];
  return `rgb(${base.join(" ")})`;
}

/** Unsaved bots keep the Flat material and derive their body, color and face from their name. */
function resolveBotAppearance(
  name: string,
  stored?: Record<string, unknown> | null,
): CharacterAppearance {
  if (stored) {
    const checked = validateAppearance(stored);
    if (checked.ok) return checked.appearance;
  }
  // Renaming a bot preserves the handle that generated its original character.
  const seed = typeof stored?.["seed"] === "string" ? stored["seed"] : name;
  const h = hashName(seed.toLowerCase());
  const body = BODIES[h % BODIES.length]?.id ?? DEFAULT_APPEARANCE.body;
  const palette = PALETTES[Math.floor(h / 7) % PALETTES.length]?.id ?? DEFAULT_APPEARANCE.palette;
  const face = FACES[Math.floor(h / 19) % FACES.length]?.id ?? DEFAULT_APPEARANCE.face;
  const candidate: CharacterAppearance = {
    ...DEFAULT_APPEARANCE,
    body,
    palette,
    face,
  };
  const checked = validateAppearance(candidate);
  return checked.ok ? checked.appearance : DEFAULT_APPEARANCE;
}

/**
 * Renders a Team Bot as a live 3D character via `@concors/supervisor-character`.
 * When `working` is true, the character acts the `thinking` state with body motion; otherwise it
 * sits still (for compact sidebar/message marks) or gently idles (for large hero/details avatars).
 */
export function TeamBotCharacterMark({
  name,
  appearance: stored,
  size,
  working = false,
  animate = false,
}: {
  name: string;
  appearance?: Record<string, unknown> | null | undefined;
  size: number;
  working?: boolean;
  animate?: boolean;
}) {
  const reduced = useReducedMotion();
  const appearance = useMemo(() => resolveBotAppearance(name, stored), [name, stored]);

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
      state={working ? "thinking" : "idle"}
      size={size}
      label=""
      bodyMotion={working && !reduced}
      furMotion={false}
      brushing={false}
      cursorTracking={animate && !working && !reduced}
      paused={reduced || (!working && !animate)}
      renderUnavailable={still}
    />
  );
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
  // The side-by-side layout needs a 400px control column plus room for the avatar.
  const narrow = useMediaQuery("(max-width: 719px)");
  const stacked = useContext(CompactLayoutContext) || narrow;
  const glyphSize = stacked ? 44 : 40;
  const initialAppearance = useMemo(() => resolveBotAppearance(botName, stored), [botName, stored]);
  const [appearance, setAppearance] = useState<CharacterAppearance>(initialAppearance);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const tileShape = defaultRegistry.bodies.get(shownBody) ?? supervisorBody;
  const materialLooks = useMemo(
    () => MATERIALS.map((material) => ({ ...appearance, body: shownBody, material: material.id })),
    [appearance, shownBody],
  );

  const changed = !stored || !sameAppearance(appearance, initialAppearance);
  const ready = changed && !pending;
  const choose = (patch: Partial<CharacterAppearance>) =>
    setAppearance((current) => ({ ...current, ...patch }));

  const submitButton = (
    <Button
      type="submit"
      size={stacked ? "lg" : "xl"}
      disabled={!ready}
      className={stacked ? "w-full" : "w-full max-w-[280px]"}
    >
      {pending ? "Saving…" : "Save character"}
    </Button>
  );
  const errorMessage = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );

  const previewFallback = (size: number) => (
    <div
      className="flex items-center justify-center rounded-full text-sm font-semibold text-white"
      style={{ width: size, height: size, background: paletteColor(appearance.palette) }}
    >
      <span className="truncate">@{botName}</span>
    </div>
  );

  const board = stacked ? (
    <div
      data-bot-board=""
      className="flex max-h-[140px] min-w-0 shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-muted/50 p-2"
    >
      <div data-body-pending={bodyPending ? "" : undefined} style={pendingStyle}>
        <SupervisorCharacter
          appearance={appearance}
          state="idle"
          size={72}
          label=""
          onMaterialStatus={onBoardStatus}
          renderUnavailable={() => previewFallback(72)}
        />
      </div>
      <div className="max-w-full truncate text-sm font-semibold">@{botName}</div>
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
        <SupervisorCharacter
          appearance={appearance}
          state="idle"
          size={200}
          label=""
          onMaterialStatus={onBoardStatus}
          renderUnavailable={() => previewFallback(120)}
        />
      </div>
      <div className="max-w-full truncate text-base font-semibold">@{botName}</div>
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
        className={stacked ? "grid grid-cols-6 justify-items-center" : "flex justify-between px-1"}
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
              {board}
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
              {board}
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

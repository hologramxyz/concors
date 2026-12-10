import { useId, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_APPEARANCE,
  SupervisorCharacter,
  defaultRegistry,
  sameAppearance,
  supervisorBody,
  validateAppearance,
  type CharacterAppearance,
} from "@concors/supervisor-character";
// The character's own layout, loaded with it.
import "@concors/supervisor-character/styles.css";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BodyGlyph } from "./character-glyph";
import {
  SUPERVISOR_NAME,
  SUPERVISOR_NAME_LIMIT,
  saveSupervisorIdentity,
  type SupervisorIdentity,
} from "./supervisor-identity";

/**
 * Everything that draws the Supervisor's chosen character, from the character package. The app
 * loads this module only once a character has been chosen, or the customize dialog opens, so the
 * package (and the 3D library under it) stays out of the app's first load.
 */

const BODIES = [...defaultRegistry.bodies.values()];
const PALETTES = [...defaultRegistry.palettes.values()];

/** A saved look the package can draw, brought up to date; null when it cannot draw it. */
function appearanceOf(look: Record<string, unknown> | null): CharacterAppearance | null {
  if (!look) return null;
  const result = validateAppearance(look);
  return result.ok ? result.appearance : null;
}

/** A character palette's base colour as CSS, from the package's registry. */
function paletteColor(id: string): string {
  const base = defaultRegistry.palettes.get(id)?.base ?? [0, 0, 0];
  return `rgb(${base.join(" ")})`;
}

/**
 * The character at a small size, still: its body's outline in its colour with its eyes at rest,
 * as static SVG, so a sidebar row or a mention never starts a 3D view. `fallback` shows for a
 * look the package cannot draw.
 */
export function CharacterMark({
  look,
  size,
  className,
  fallback,
}: {
  look: Record<string, unknown> | null;
  size: number;
  className?: string | undefined;
  fallback: ReactNode;
}) {
  const appearance = appearanceOf(look);
  if (!appearance) return <>{fallback}</>;
  return (
    <span
      data-supervisor-character-mark={appearance.body}
      aria-hidden="true"
      className={className}
      style={{ color: paletteColor(appearance.palette), display: "inline-flex" }}
    >
      <BodyGlyph
        shape={defaultRegistry.bodies.get(appearance.body) ?? supervisorBody}
        face={defaultRegistry.faces.get(appearance.face)}
        size={size}
        opacity={1}
      />
    </span>
  );
}

/**
 * The character large and alive: its eyes follow and blink, and it looks busy while the
 * Supervisor works. Where this browser cannot draw it (no WebGL), its still mark instead.
 */
export function CharacterFigure({
  look,
  size,
  working = false,
  fallback,
}: {
  look: Record<string, unknown> | null;
  size: number;
  working?: boolean;
  fallback: ReactNode;
}) {
  const appearance = appearanceOf(look);
  if (!appearance) return <>{fallback}</>;
  return (
    <SupervisorCharacter
      appearance={appearance}
      state={working ? "working" : "idle"}
      size={size}
      label=""
      renderUnavailable={() => <CharacterMark look={look} size={size} fallback={fallback} />}
    />
  );
}

/**
 * Names the Supervisor and picks its character: a live preview with the name under it, the body
 * and colour to choose from, then Cancel and Save. Look only: nothing here changes what it is told
 * or may do. Saved on this device; Save waits for a change. Ported from the bots prototype's
 * dialog, for the one Supervisor.
 */
export function CustomizeDialog({
  identity,
  onClose,
}: {
  identity: SupervisorIdentity;
  onClose: () => void;
}) {
  const [initial] = useState(() => ({
    name: identity.name,
    appearance: appearanceOf(identity.look) ?? DEFAULT_APPEARANCE,
  }));
  const [name, setName] = useState(initial.name);
  const [appearance, setAppearance] = useState<CharacterAppearance>(initial.appearance);
  const field = useRef<HTMLInputElement>(null);
  const changed =
    name.trim() !== initial.name.trim() || !sameAppearance(appearance, initial.appearance);
  const ready = !!name.trim() && changed;
  const choose = (patch: Partial<CharacterAppearance>) =>
    setAppearance((current) => ({ ...current, ...patch }));
  const save = () => {
    if (!ready) return;
    saveSupervisorIdentity({
      name: name.trim(),
      look: appearance as unknown as Record<string, unknown>,
    });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-[640px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          field.current?.focus();
          field.current?.select();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-ui font-medium">Customize {initial.name}</DialogTitle>
        </DialogHeader>
        <form
          id="customize-supervisor"
          data-customize-supervisor=""
          className="grid min-w-0 gap-5 sm:grid-cols-[220px_minmax(0,1fr)]"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          {/* The live character, its name under it. */}
          <div className="flex min-w-0 flex-col items-center gap-3 rounded-lg bg-muted/50 p-4">
            <div data-customize-preview="" className="flex h-[160px] items-center justify-center">
              <CharacterFigure
                look={appearance as unknown as Record<string, unknown>}
                size={160}
                fallback={null}
              />
            </div>
            <Input
              ref={field}
              aria-label="Name"
              placeholder={SUPERVISOR_NAME}
              value={name}
              maxLength={SUPERVISOR_NAME_LIMIT}
              autoComplete="off"
              className="w-full text-center"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          {/* The character picker: its body, then its colour. */}
          <div className="flex min-w-0 flex-col gap-4">
            <ChoiceGroup title="Body" className="grid grid-cols-6 gap-1.5">
              {(group) =>
                BODIES.map((body) => (
                  <ChoiceOption
                    key={body.id}
                    group={group}
                    label={body.label}
                    checked={appearance.body === body.id}
                    onChoose={() => choose({ body: body.id })}
                    className={TILE}
                  >
                    <span
                      className="flex aspect-square w-full items-center justify-center p-1"
                      style={{ color: paletteColor(appearance.palette) }}
                    >
                      <BodyGlyph shape={body} size={32} opacity={1} />
                    </span>
                  </ChoiceOption>
                ))
              }
            </ChoiceGroup>
            <ChoiceGroup title="Colour" className="grid grid-cols-6 gap-1.5">
              {(group) =>
                PALETTES.map((palette) => (
                  <ChoiceOption
                    key={palette.id}
                    group={group}
                    label={palette.label}
                    checked={appearance.palette === palette.id}
                    onChoose={() => choose({ palette: palette.id })}
                    className={TILE}
                  >
                    <span
                      aria-hidden="true"
                      className="m-2 block aspect-square w-full max-w-6 rounded-full"
                      style={{ background: paletteColor(palette.id) }}
                    />
                  </ChoiceOption>
                ))
              }
            </ChoiceGroup>
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="customize-supervisor" disabled={!ready}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A choice tile: a bordered square, filled and outlined when chosen, ringed on keyboard focus. */
const TILE =
  "relative flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center rounded-lg border transition-colors hover:bg-muted/70 motion-reduce:transition-none has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring";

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
      <div id={`${id}-title`} className="mb-2 text-xs font-medium text-muted-foreground">
        {title}
      </div>
      <div className={className}>{children(`${id}-choice`)}</div>
    </div>
  );
}

/** An option named by its radio's label and its tooltip; what it shows is `children`. */
function ChoiceOption({
  group,
  label,
  checked,
  onChoose,
  className,
  children,
}: {
  group: string;
  label: string;
  checked: boolean;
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
            onChange={onChoose}
          />
          {children}
        </label>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

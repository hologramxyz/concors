import {
  DEFAULT_APPEARANCE,
  createAppearance,
  defaultRegistry,
  validateAppearance,
  type CharacterAppearance,
} from "@concors/supervisor-character";
import { SUPERVISOR_LOOK_CAPABILITY, type WorkspaceSnapshot } from "@concors/protocol";
import { botShape, type BotShape } from "./bot-shapes";

/**
 * Where a bot has no saved look yet, the look it starts from, by the shape it showed before looks
 * were kept: each a different body and colour, so bots that looked different still do.
 */
const STARTING_LOOKS: Record<BotShape, Parameters<typeof createAppearance>[0]> = {
  supervisor: {},
  square: { body: "bear", palette: "blue" },
  triangle: { body: "flame", palette: "orange" },
  diamond: { body: "spark", palette: "violet" },
  hexagon: { body: "pebble", palette: "green" },
  pentagon: { body: "ghost", palette: "pink" },
};

/** The look a bot of `shape` starts from until the person saves one. */
export function startingLook(shape: BotShape): CharacterAppearance {
  return createAppearance(STARTING_LOOKS[shape]);
}

export interface BotLook {
  appearance: CharacterAppearance;
  /** Its own saved look; false for a starting look, which is only saved when the person saves. */
  saved: boolean;
}

/**
 * A bot's look: the one it saved, checked with the character package (an older one is brought up
 * to date), or, when it has none or the package cannot draw it, its starting look.
 */
export function botLook(
  workspace: Pick<WorkspaceSnapshot, "bots"> | null | undefined,
  botId: string,
): BotLook {
  const stored = workspace?.bots?.find((bot) => bot.id === botId)?.appearance;
  return lookOf(stored, botShape(workspace, botId));
}

/** `botLook` from its parts: a bot's stored look, if any, and the shape it showed before. */
export function lookOf(stored: unknown, shape: BotShape): BotLook {
  if (stored) {
    const result = validateAppearance(stored);
    if (result.ok) return { appearance: result.appearance, saved: true };
  }
  return { appearance: startingLook(shape), saved: false };
}

/**
 * The original Supervisor's look: the one the person saved, checked with the character package as a
 * bot's is, or, with none saved or one the package cannot draw, the package's default look
 * (`DEFAULT_APPEARANCE`). The default is only stored once the person saves.
 */
export function supervisorLook(
  workspace: Pick<WorkspaceSnapshot, "supervisorAppearance"> | null | undefined,
): BotLook {
  const stored = workspace?.supervisorAppearance;
  if (stored) {
    const result = validateAppearance(stored);
    if (result.ok) return { appearance: result.appearance, saved: true };
  }
  return { appearance: DEFAULT_APPEARANCE, saved: false };
}

/** Whether this machine's daemon keeps the original Supervisor's look, so it can be changed. */
export function canSaveSupervisorLook(
  connection: {
    state: { status: string; daemon?: { capabilities?: readonly string[] | undefined } };
  } | null,
) {
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon?.capabilities?.includes(SUPERVISOR_LOOK_CAPABILITY)
  );
}

/**
 * The look a new bot starts from: the first body and colour, in the registry's order, that neither
 * the original Supervisor nor any bot has, Flat with the first face. Every pair taken, the default.
 */
export function freshLook(
  workspace: Pick<WorkspaceSnapshot, "bots" | "supervisorAppearance"> | null | undefined,
): CharacterAppearance {
  const pair = (look: CharacterAppearance) => `${look.body}\n${look.palette}`;
  const used = new Set([
    pair(supervisorLook(workspace).appearance),
    ...(workspace?.bots ?? []).map((bot) => pair(botLook(workspace, bot.id).appearance)),
  ]);
  for (const body of defaultRegistry.bodies.keys())
    for (const palette of defaultRegistry.palettes.keys())
      if (!used.has(`${body}\n${palette}`))
        return createAppearance({
          body,
          palette,
          material: DEFAULT_APPEARANCE.material,
          face: DEFAULT_APPEARANCE.face,
        } as Parameters<typeof createAppearance>[0]);
  return DEFAULT_APPEARANCE;
}

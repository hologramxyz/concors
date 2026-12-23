// 0.20.21, Make a bot from its character, as one continuous scene. It opens on "@designer" and its
// role, as Bot settings shows a new bot. Then, for each next name: the name goes back into the
// field and is deleted letter by letter while its role fades out; the next name is typed; when it
// is whole the character takes the look that name gives, once, with a small squash; the field
// becomes "@name" and its role fades up. After "writer" the three bots stand side by side, then
// the other two leave and designer returns to the middle, where the loop began. Each look and role
// is the app's own for that name. Drawn with the app's own parts (the character, the field, the
// settings card's name and role) in the frame the other clips show the app in: the window's
// background around its content panel. It plays the change; it does not run the app.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SupervisorCharacter } from "@concors/supervisor-character";
import "@concors/supervisor-character/styles.css";

import { Input } from "@/components/ui/input";
import { primitive } from "@/design-system/tokens";
import { resolveBotAppearance } from "@/team/bot-palette";
import { inferBotProfile } from "@/team/bot-profile";

import type { SceneTiming, SceneView } from "./main";
import { mix, ms, progress } from "./motion";

/**
 * Three everyday names with three different looks and roles. "engineer" was left out: it gets the
 * same body and colour as "designer", with only another face.
 */
const NAMES = ["designer", "reviewer", "writer"] as const;
/** One letter every this many milliseconds, a steady typist: three frames each. */
const LETTER = 100;
/** The settings card's character. */
const SIZE = 72;
/**
 * The character's clock, held, and its idle's seed: one moment of its idle, with its eyes open,
 * the same for every bot, so two copies of one character never differ.
 */
const POSE = 2400;
const SEED = 1;
// The field's text (14, regular) and the settings card's name (text-lg: 16, medium).
const { size, weight } = primitive.font;
const [FIELD_SIZE, NAME_SIZE] = [parseFloat(size[14]), parseFloat(size[16])];
/** How long each result stays, and the three bots together. */
const HOLD = 1000;
const FINALE_HOLD = 1500;
/** From one bot's middle to the next when they stand side by side, in the bots' CSS pixels. */
const APART = 112;
/**
 * The frame, drawn as large as the Plugins clip draws the app's (filmed at 2x in an 800-wide
 * window and scaled to the 1024-pixel frame: 1.28 frame pixels to a CSS pixel; this scene is drawn
 * at 4x), so the background, the panel's corners and the space around it match.
 */
const FRAME = 1.28 / 4;
/** The bots, as large as three side by side allow with room around them. */
const SCALE = 0.68;

type Token = Parameters<typeof ms>[0];
type Curve = Parameters<typeof progress>[3];
const ease = (t: number, start: number, token: Token, curve: Curve) =>
  t < start ? 0 : progress(t, start, token, curve);

/** One change from a shown name to the next: its moments, from `start`. */
function change(from: string, to: string, start: number) {
  const deleting = start + ms("slow");
  const typing = deleting + from.length * LETTER;
  const typed = typing + (to.length - 1) * LETTER;
  const squash = typed + ms("quick");
  const changed = squash + ms("quick");
  const settled = changed + ms("slow");
  const role = changed + ms("quick");
  const shown = role + ms("slow");
  return { from, to, start, deleting, typing, squash, changed, settled, role, shown };
}
type Change = ReturnType<typeof change>;

const CHANGES = NAMES.slice(1).reduce<Change[]>((changes, to, i) => {
  const from = NAMES[i] ?? to;
  const start = (changes.at(-1)?.shown ?? 0) + HOLD;
  return [...changes, change(from, to, start)];
}, []);
const lastChange = CHANGES.at(-1);
if (!lastChange) throw new Error("No changes");
// The finale: the last bot moves aside, the other two arrive, they hold, the two leave, and the
// first returns to the middle. One thing moves at a time, so no two bots ever overlap.
const aside = lastChange.shown + HOLD;
// The other two start arriving as the last nears its place, far enough off that none overlap.
const arriving = aside + ms("base");
const together = arriving + ms("slow");
const leaving = together + FINALE_HOLD;
const returning = leaving + ms("slow-out");
const end = returning + ms("slow");

interface Shown {
  /** The name whose look the character has. */
  look: string;
  /** The name as "@name", and how far it has grown out of the field (0: the field). */
  label: string;
  morph: number;
  /** What the field holds. */
  text: string;
  /** The name whose role shows, and how far it has faded up. */
  role: string;
  roleIn: number;
  squash: number;
}

const still = (name: string): Shown => ({
  look: name,
  label: name,
  morph: 1,
  text: name,
  role: name,
  roleIn: 1,
  squash: 0,
});

/** What the bot that is there from start to finish shows at `t`. */
function live(t: number): Shown {
  const now = CHANGES.findLast((c) => c.start <= t);
  if (!now) return still(NAMES[0]);
  const { from, to } = now;
  const squash =
    t >= now.squash && t < now.settled
      ? t < now.changed
        ? ease(t, now.squash, "quick", "in")
        : 1 - ease(t, now.changed, "slow", "out")
      : 0;
  const look = t < now.changed ? from : to;
  if (t < now.deleting) {
    const morph = 1 - ease(t, now.start, "slow", "move");
    return { look, label: from, morph, text: from, role: from, roleIn: 1, squash };
  }
  if (t < now.typing) {
    const left = Math.max(0, from.length - 1 - Math.floor((t - now.deleting) / LETTER));
    const roleIn = 1 - ease(t, now.deleting, "slow-out", "in");
    return { look, label: from, morph: 0, text: from.slice(0, left), role: from, roleIn, squash };
  }
  if (t < now.changed) {
    const letters = Math.min(to.length, Math.floor((t - now.typing) / LETTER) + 1);
    return { look, label: to, morph: 0, text: to.slice(0, letters), role: to, roleIn: 0, squash };
  }
  const morph = ease(t, now.changed, "slow", "move");
  const roleIn = ease(t, now.role, "slow", "out");
  return { look, label: to, morph, text: to, role: to, roleIn, squash };
}

interface Placed extends Shown {
  key: string;
  /** Across from the middle, in the bots' CSS pixels. */
  x: number;
  opacity: number;
  /** How far it has risen into place as it arrives. */
  rise: number;
}

/**
 * Every bot on screen at `t`. `shift` moves the three side by side so that what they draw, and
 * not their middles, is centred: their names and roles differ in width.
 */
function bots(t: number, shift = 0): Placed[] {
  if (t < aside) return [{ key: "live", ...live(t), x: 0, opacity: 1, rise: 1 }];
  const rise = ease(t, arriving, "slow", "out");
  const away = 1 - ease(t, leaving, "slow-out", "in");
  const [first, second, last] = NAMES;
  return [
    {
      key: "live",
      ...still(last),
      x: mix(0, APART + shift, ease(t, aside, "slow", "move")),
      opacity: away,
      rise: 1,
    },
    {
      key: first,
      ...still(first),
      x: mix(-APART + shift, 0, ease(t, returning, "slow", "move")),
      opacity: rise,
      rise,
    },
    { key: second, ...still(second), x: shift, opacity: rise * away, rise },
  ];
}

export const botFromCharacter: SceneTiming = {
  duration: end,
  // Halfway through the three bots' hold.
  result: (together + leaving) / 2,
  look: (t) =>
    bots(t)
      .map((bot) => `${bot.key}:${bot.look}`)
      .join(" "),
};

/** One bot: its character, its name (a field while it is typed) and its role. */
function Bot({
  look,
  label,
  morph,
  text,
  role,
  roleIn,
  squash,
  x,
  opacity,
  rise,
}: Omit<Placed, "key">) {
  const appearance = useMemo(() => resolveBotAppearance(look, null), [look]);
  const clock = useMemo(() => ({ now: () => POSE, since: 0 }), []);
  const at = useRef<HTMLSpanElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Focused, as New bot opens it: the field's outline shows on the panel.
  const focus = (input: HTMLInputElement | null) => input?.focus({ preventScroll: true });
  // Until the "@" is whole, the name moves left by half of what is not yet there, so the name
  // stays where the field centred it. Measured each frame in the name's own pixels (the scene's
  // zoom shrinks what the screen reports), at the size and weight drawn.
  useLayoutEffect(() => {
    const sign = at.current;
    const name = heading.current;
    if (!sign || !name) return;
    name.style.transform =
      morph < 1 ? `translateX(${(-(1 - morph) * sign.offsetWidth) / 2}px)` : "";
  });
  const fontSize = mix(FIELD_SIZE, NAME_SIZE, morph);

  return (
    <div
      data-bot=""
      className="flex flex-col items-center gap-ds-2 text-center [grid-area:1/1]"
      style={{
        opacity,
        // On a layer of its own throughout, so moving it never shifts what it draws.
        transform: `translate(${x}px, ${mix(4, 0, rise)}px)`,
        willChange: "transform",
      }}
    >
      <div
        data-ink=""
        style={{
          transform: `scale(${mix(1, 1.06, squash)}, ${mix(1, 0.92, squash)})`,
          transformOrigin: "50% 80%",
          willChange: "transform",
        }}
      >
        <SupervisorCharacter
          appearance={appearance}
          state="idle"
          size={SIZE}
          label=""
          cursorTracking={false}
          bodyMotion={false}
          furMotion={false}
          brushing={false}
          reducedMotion={false}
          sync={clock}
          seed={SEED}
        />
      </div>
      <div className="relative flex h-7 w-52 items-center justify-center">
        {morph < 1 && (
          // The field's box, fading as its name becomes the bot's (or back). Its own text is
          // hidden: the name over it is one element throughout, so it never jumps. No placeholder:
          // the field is only ever empty between one name and the next.
          <Input
            ref={focus}
            aria-label="Bot name"
            readOnly
            tabIndex={-1}
            value={text}
            className="absolute inset-x-6 w-auto text-center text-transparent"
            style={{ opacity: 1 - morph }}
          />
        )}
        {/*
          The name: in the field's size and weight while it is typed, growing into the settings
          card's "@name". The "@" fades in beside it as it slides back to the middle.
        */}
        <h3
          ref={heading}
          data-ink=""
          className="relative max-w-full truncate text-lg font-medium"
          style={
            morph < 1
              ? {
                  fontSize: `${fontSize}px`,
                  fontWeight: mix(weight.regular, weight.medium, morph),
                }
              : undefined
          }
        >
          <span
            ref={at}
            className="inline-block"
            style={morph < 1 ? { opacity: morph } : undefined}
          >
            @
          </span>
          {morph > 0 ? label : text}
        </h3>
      </div>
      <p
        data-ink=""
        className="text-muted-foreground"
        style={{
          opacity: roleIn,
          transform: roleIn < 1 ? `translateY(${mix(4, 0, roleIn)}px)` : undefined,
        }}
      >
        {inferBotProfile(role).role}
      </p>
    </div>
  );
}

export const BotFromCharacter: SceneView = ({ t, drawn }) => {
  const group = useRef<HTMLDivElement>(null);
  // Measured once the three stand together: how far to move them so what they draw is centred.
  const [shift, setShift] = useState<number>();
  useLayoutEffect(() => {
    const columns = [...(group.current?.querySelectorAll<HTMLElement>("[data-bot]") ?? [])];
    if (shift !== undefined || columns.length !== NAMES.length) return;
    // Each bot's drawing either side of its middle, in the bots' own pixels, where they will stand.
    const sides = columns.map((column) => {
      const box = column.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      const inks = [...column.querySelectorAll("[data-ink]")].map((ink) =>
        ink.getBoundingClientRect(),
      );
      return {
        left: (Math.min(...inks.map((ink) => ink.left)) - middle) / SCALE,
        right: (Math.max(...inks.map((ink) => ink.right)) - middle) / SCALE,
      };
    });
    // In the order they are drawn: the last (moving right), the first (left), the second (middle).
    const [last, first, second] = sides;
    if (!last || !first || !second) return;
    const left = Math.min(-APART + first.left, second.left, APART + last.left);
    const right = Math.max(-APART + first.right, second.right, APART + last.right);
    setShift(-(left + right) / 2);
  });
  useEffect(() => drawn());
  return (
    // The window's background and its content panel, as the other clips show the app.
    <div className="h-dvh w-dvw bg-sidebar">
      <div className="flex size-full" style={{ zoom: FRAME }}>
        <div className="m-2 flex flex-1 items-center justify-center rounded-lg bg-background shadow-xs">
          <div ref={group} className="grid pb-ds-2" style={{ zoom: SCALE / FRAME }}>
            {bots(t, shift).map(({ key, ...bot }) => (
              <Bot key={key} {...bot} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

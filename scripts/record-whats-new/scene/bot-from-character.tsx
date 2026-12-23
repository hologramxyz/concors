// 0.20.21, Make a bot from its character, as one scene: an empty name and the character it
// follows; "designer" typed in; the character takes the look the whole name gives, once, with a
// small squash; the field becomes the bot's "@designer" and the role the name gives fades up under
// it, as Bot settings shows them; then it all fades back to the empty name. Drawn with the app's
// own parts (the character, the field, the settings card's name and role), on the What's new
// dialog's surface, at the size Bot settings draws its character. It plays the change; it does not
// run the app (no dialog, no request), which the real recording did in earlier rounds.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SupervisorCharacter, type MaterialStatus } from "@concors/supervisor-character";
import "@concors/supervisor-character/styles.css";

import { Input } from "@/components/ui/input";
import { primitive } from "@/design-system/tokens";
import { resolveBotAppearance } from "@/team/bot-palette";
import { inferBotProfile } from "@/team/bot-profile";

import type { SceneTiming, SceneView } from "./main";
import { mix, ms, progress } from "./motion";

const NAME = "designer";
/** One letter every this many milliseconds, a steady typist: three frames each. */
const LETTER = 100;
/** The settings card's character. */
const SIZE = 72;
/** The character's clock, held: a moment of its idle with its eyes open. */
const POSE = 2400;
// The field's text (14, regular) and the settings card's name (text-lg: 16, medium).
const { size, weight } = primitive.font;
const [FIELD_SIZE, NAME_SIZE] = [parseFloat(size[14]), parseFloat(size[16])];

// The scene's moments, in milliseconds from the empty name. Every change lasts a duration token.
const typing = 400;
const typed = typing + (NAME.length - 1) * LETTER;
const squash = typed + ms("quick");
const changed = squash + ms("quick");
const settled = changed + ms("slow");
const named = changed;
const role = named + ms("quick");
const shown = role + ms("slow");
const leaving = shown + 1200;
const left = leaving + ms("slow-out");
const back = left + ms("slow");

export const botFromCharacter: SceneTiming = {
  duration: back,
  // Halfway through the hold on the result.
  result: (shown + leaving) / 2,
};

export const BotFromCharacter: SceneView = ({ t, drawn }) => {
  const empty = useMemo(() => resolveBotAppearance("bot", null), []);
  const bot = useMemo(() => resolveBotAppearance(NAME, null), []);
  const { role: given } = inferBotProfile(NAME);
  const clock = useMemo(() => ({ now: () => POSE, since: 0 }), []);
  const [status, setStatus] = useState<MaterialStatus>("loading");
  const at = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLHeadingElement>(null);
  // Focused, as New bot opens it: the field's outline shows on the dialog's surface.
  const focus = (input: HTMLInputElement | null) => input?.focus({ preventScroll: true });
  // The "@"'s width for each pixel of font size, measured once the name replaces the field.
  const [atPerPixel, setAtPerPixel] = useState(0);
  const field = t < named || t >= left;
  useLayoutEffect(() => {
    const sign = at.current;
    const name = label.current;
    if (field || !sign || !name) return;
    setAtPerPixel(sign.getBoundingClientRect().width / parseFloat(getComputedStyle(name).fontSize));
  }, [field]);

  const isNew = t >= changed && t < left;
  // Down over a quick moment, and back over a slow one, from the character's foot.
  const down =
    t < changed ? progress(t, squash, "quick", "in") : 1 - progress(t, changed, "slow", "out");
  const squashed = t >= squash && t < settled ? down : 0;
  const away = t >= leaving ? progress(t, leaving, "slow-out", "in") : 0;
  const returning = t >= left ? progress(t, left, "slow", "out") : 1;
  const letters =
    t < typing || t >= left ? 0 : Math.min(NAME.length, Math.floor((t - typing) / LETTER) + 1);
  const morph = t >= named && t < left ? progress(t, named, "slow", "move") : 0;
  const rising = t >= role && t < left ? progress(t, role, "slow", "out") : 0;

  // Answers once the character has drawn the look this frame asks for.
  useEffect(() => {
    if (status === "ready" || status === "unsupported" || status === "failed") drawn();
  });

  return (
    // The settings card's column, scaled so the character is as large as Bot settings showed it
    // in the earlier clip (its drawing a quarter of the frame's width). The character's canvas has
    // room above its drawing: the space below the role makes up for it.
    <div className="flex h-dvh w-dvw items-center justify-center bg-(--ds-glass-solid)">
      <div className="flex flex-col items-center gap-ds-2 pb-ds-2 text-center [zoom:1.07]">
        <div
          style={{
            opacity: t >= left ? returning : 1 - away,
            // Nothing at rest, so the held picture is drawn the same way on every frame.
            transform: squashed
              ? `scale(${mix(1, 1.06, squashed)}, ${mix(1, 0.92, squashed)})`
              : undefined,
            transformOrigin: "50% 80%",
          }}
        >
          <SupervisorCharacter
            appearance={isNew ? bot : empty}
            state="idle"
            size={SIZE}
            label=""
            cursorTracking={false}
            bodyMotion={false}
            furMotion={false}
            brushing={false}
            reducedMotion={false}
            sync={clock}
            onMaterialStatus={setStatus}
          />
        </div>
        <div className="relative flex h-7 w-52 items-center justify-center">
          {field ? (
            <Input
              ref={focus}
              aria-label="Bot name"
              readOnly
              tabIndex={-1}
              value={NAME.slice(0, letters)}
              placeholder="Name your bot"
              className="absolute inset-x-6 w-auto text-center"
              style={{ opacity: t >= left ? returning : 1 }}
            />
          ) : (
            <>
              {/* The field, giving way to the name it held. */}
              <Input
                ref={focus}
                aria-hidden
                readOnly
                tabIndex={-1}
                value={NAME}
                className="absolute inset-x-6 w-auto text-center text-transparent"
                style={{ opacity: 1 - morph }}
              />
              {/*
                The name, as the field drew it at first (its size and weight), growing into the
                settings card's: the "@" fades in beside it as it slides back to the middle.
              */}
              <h3
                ref={label}
                className="relative max-w-full truncate text-lg font-medium"
                style={
                  morph < 1
                    ? {
                        fontSize: `${mix(FIELD_SIZE, NAME_SIZE, morph)}px`,
                        fontWeight: mix(weight.regular, weight.medium, morph),
                        transform: `translateX(${(-(1 - morph) * atPerPixel * mix(FIELD_SIZE, NAME_SIZE, morph)) / 2}px)`,
                        opacity: 1 - away,
                      }
                    : { opacity: 1 - away }
                }
              >
                <span ref={at} style={morph < 1 ? { opacity: morph } : undefined}>
                  @
                </span>
                {NAME}
              </h3>
            </>
          )}
        </div>
        <p
          className="text-muted-foreground"
          style={{
            opacity: rising * (1 - away),
            transform: rising < 1 ? `translateY(${mix(4, 0, rising)}px)` : undefined,
          }}
        >
          {given}
        </p>
      </div>
    </div>
  );
};

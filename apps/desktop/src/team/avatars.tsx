import type { CharacterState } from "@concors/supervisor-character";
import { lazy, Suspense, type ComponentProps } from "react";
import { AvatarImage } from "@/components/account-avatar";
import { cn } from "cn";
import { memberPhoto } from "./member-photo";
import { ProviderMark } from "./provider-mark";
import { providerMark } from "./external-provider";

const characterViews = () => import("./bot-character-views");
const LazyTeamBotCharacterMark = lazy(() =>
  characterViews().then((m) => ({ default: m.TeamBotCharacterMark })),
);
const LazyTeamBotCustomizeDialog = lazy(() =>
  characterViews().then((m) => ({ default: m.TeamBotCustomizeDialog })),
);
const LazyBotTrio = lazy(() => characterViews().then((m) => ({ default: m.BotTrio })));
const LazyBotTemplates = lazy(() => characterViews().then((m) => ({ default: m.BotTemplates })));
const LazyNewBotStudio = lazy(() => characterViews().then((m) => ({ default: m.NewBotStudio })));

/** Lazy-loaded: the picture an empty Bots panel shows. Its room is held until the characters load. */
export function BotTrio() {
  return (
    <span className="flex items-end" style={{ height: 96 }}>
      <Suspense fallback={null}>
        <LazyBotTrio />
      </Suspense>
    </span>
  );
}

/** Lazy-loaded: the template tiles New bot has, for a page's own grid. */
export function BotTemplates(props: ComponentProps<typeof LazyBotTemplates>) {
  return (
    <Suspense fallback={null}>
      <LazyBotTemplates {...props} />
    </Suspense>
  );
}

/** Lazy-loaded: create a bot from a template or connect an existing bot. */
export function NewBotDialog(props: ComponentProps<typeof LazyNewBotStudio>) {
  return (
    <Suspense fallback={null}>
      <LazyNewBotStudio {...props} />
    </Suspense>
  );
}

// Keep the space stable until the character module is ready. A temporary avatar
// here would change the bot's identity between first paint and the first frame.
export function BotAvatar({
  name,
  appearance,
  size = 20,
  working = false,
  animate = false,
  glance,
  state,
  className,
}: {
  name: string;
  appearance?: Record<string, unknown> | null | undefined;
  size?: number;
  working?: boolean;
  animate?: boolean;
  /** A new value plays an expression once (see TeamBotCharacterMark). */
  glance?: number | undefined;
  /** The character's state, when the turn says more than working (TeamBotCharacterMark). */
  state?: CharacterState | undefined;
  className?: string;
}) {
  const mark = providerMark(appearance);
  return (
    <span
      aria-hidden="true"
      data-bot-avatar=""
      data-bot-character={name}
      data-bot-working={working ? "" : undefined}
      data-character-state={state ?? (working ? "thinking" : "idle")}
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      {mark ? (
        <ProviderMark provider={mark} size={size} />
      ) : (
        <Suspense fallback={null}>
          <LazyTeamBotCharacterMark
            name={name}
            appearance={appearance}
            size={size}
            working={working}
            animate={animate}
            glance={glance}
            state={state}
          />
        </Suspense>
      )}
    </span>
  );
}

/** Lazy-loaded 3D character customizer dialog for a Team Bot. */
export function CustomizeBotDialog({
  botName,
  initialAppearance,
  onSave,
  onClose,
}: {
  botName: string;
  initialAppearance?: Record<string, unknown> | null | undefined;
  onSave: (appearance: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Suspense fallback={null}>
      <LazyTeamBotCustomizeDialog
        botName={botName}
        initialAppearance={initialAppearance}
        onSave={onSave}
        onClose={onClose}
      />
    </Suspense>
  );
}

export function PersonAvatar({
  id,
  name,
  image,
  size = 20,
}: {
  id: string;
  name: string;
  image?: string | null | undefined;
  size?: number;
}) {
  const { src, backgroundColor } = memberPhoto(id, image);
  const initial = (
    <span
      data-initial={(name.trim()[0] ?? "?").toUpperCase()}
      className="before:content-[attr(data-initial)]"
    />
  );
  return (
    <span
      aria-hidden="true"
      data-team-avatar={id}
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg font-semibold text-white select-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.42)),
        backgroundColor,
      }}
    >
      {src ? <AvatarImage key={src} src={src} fallback={initial} /> : initial}
    </span>
  );
}

/** Overlapping faces, as a channel's header shows who is in it. */
export function AvatarStack({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex items-center *:-ml-1.5 *:rounded-lg *:ring-2 *:ring-background first:*:ml-0">
      {children}
    </span>
  );
}

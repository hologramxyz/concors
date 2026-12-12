import { lazy, Suspense } from "react";
import { AvatarImage } from "@/components/account-avatar";
import { cn } from "cn";

const characterViews = () => import("./bot-character-views");
const LazyTeamBotCharacterMark = lazy(() =>
  characterViews().then((m) => ({ default: m.TeamBotCharacterMark })),
);
const LazyTeamBotCustomizeDialog = lazy(() =>
  characterViews().then((m) => ({ default: m.TeamBotCustomizeDialog })),
);

const PERSON_COLORS = ["#c2410c", "#2563eb", "#0f766e", "#7c3aed", "#b45309", "#be185d", "#4d7c0f"];

function hash(text: string) {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(n);
}

// Keep the space stable until the character module is ready. A temporary avatar
// here would change the bot's identity between first paint and the first frame.
export function BotAvatar({
  name,
  appearance,
  size = 20,
  working = false,
  animate = false,
  className,
}: {
  name: string;
  appearance?: Record<string, unknown> | null | undefined;
  size?: number;
  working?: boolean;
  animate?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-bot-avatar=""
      data-bot-character={name}
      data-bot-working={working ? "" : undefined}
      data-character-state={working ? "thinking" : "idle"}
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <Suspense fallback={null}>
        <LazyTeamBotCharacterMark
          name={name}
          appearance={appearance}
          size={size}
          working={working}
          animate={animate}
        />
      </Suspense>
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
  className,
}: {
  id: string;
  name: string;
  image?: string | null | undefined;
  size?: number;
  className?: string | undefined;
}) {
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
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white select-none",
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.42)),
        background: PERSON_COLORS[hash(id) % PERSON_COLORS.length],
      }}
    >
      {image?.startsWith("https://") ? (
        <AvatarImage key={image} src={image} fallback={initial} />
      ) : (
        initial
      )}
    </span>
  );
}

/** Overlapping faces, as a channel's header shows who is in it. */
export function AvatarStack({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex items-center *:-ml-1.5 *:rounded-full *:ring-2 *:ring-background first:*:ml-0">
      {children}
    </span>
  );
}

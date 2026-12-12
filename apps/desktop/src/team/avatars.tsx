import { lazy, Suspense } from "react";
import { AvatarImage } from "@/components/account-avatar";
import { cn } from "cn";
import { CHARACTER_MIN, canDrawCharacter } from "./bot-character-support";

const characterViews = () => import("./bot-character-views");
const LazyTeamBotCharacterMark = lazy(() =>
  characterViews().then((m) => ({ default: m.TeamBotCharacterMark })),
);
const LazyTeamBotCustomizeDialog = lazy(() =>
  characterViews().then((m) => ({ default: m.TeamBotCustomizeDialog })),
);

// Bot shapes and fallback colors are stable across clients.
const BOT_COLORS = [
  "#8b8ef5",
  "#2ec4a6",
  "#f2b93b",
  "#ef6fb0",
  "#57a8f2",
  "#a07cf0",
  "#f26b5b",
  "#6cc95a",
];
const PERSON_COLORS = ["#c2410c", "#2563eb", "#0f766e", "#7c3aed", "#b45309", "#be185d", "#4d7c0f"];

function hash(text: string) {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(n);
}
function wavy(lobes: number, base: number, amp: number) {
  let d = "";
  for (let i = 0; i <= 180; i++) {
    const t = (i / 180) * Math.PI * 2;
    const r = base + amp * Math.cos(lobes * t);
    d += `${i ? "L" : "M"}${(50 + r * Math.sin(t)).toFixed(1)} ${(50 - r * Math.cos(t)).toFixed(1)}`;
  }
  return d + "Z";
}
const hexagon = Array.from({ length: 6 }, (_, i) => {
  const t = Math.PI / 6 + (i / 6) * Math.PI * 2;
  return `${(50 + 42 * Math.sin(t)).toFixed(1)},${(52 - 42 * Math.cos(t)).toFixed(1)}`;
}).join(" ");
// Each shape, and where its eyes sit.
const SHAPES: { eyes: number; draw: (color: string) => React.ReactNode }[] = [
  { eyes: 50, draw: (c) => <path d={wavy(8, 43.5, 3)} fill={c} /> },
  {
    eyes: 54,
    draw: (c) => (
      <path d="M12 90V48a38 38 0 0 1 76 0v42a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6z" fill={c} />
    ),
  },
  {
    eyes: 50,
    draw: (c) => (
      <polygon points={hexagon} fill={c} stroke={c} strokeWidth={12} strokeLinejoin="round" />
    ),
  },
  { eyes: 50, draw: (c) => <path d={wavy(4, 41, 6)} fill={c} /> },
  {
    eyes: 62,
    draw: (c) => (
      <polygon
        points="50,12 92,86 8,86"
        fill={c}
        stroke={c}
        strokeWidth={16}
        strokeLinejoin="round"
      />
    ),
  },
  {
    eyes: 50,
    draw: (c) => (
      <polygon
        points="50,6 94,50 50,94 6,50"
        fill={c}
        stroke={c}
        strokeWidth={14}
        strokeLinejoin="round"
      />
    ),
  },
  { eyes: 50, draw: (c) => <rect x="18" y="4" width="64" height="92" rx="32" fill={c} /> },
  {
    eyes: 50,
    draw: (c) => <path d="M50 3C85 3 97 15 97 50S85 97 50 97 3 85 3 50 15 3 50 3z" fill={c} />,
  },
];

const SHAPES_FALLBACK: (typeof SHAPES)[number] = {
  eyes: 50,
  draw: (c) => <circle cx="50" cy="50" r="46" fill={c} />,
};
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
  const n = hash(name.toLowerCase());
  const shape = SHAPES[n % SHAPES.length] ?? SHAPES_FALLBACK;
  const color = BOT_COLORS[Math.floor(n / SHAPES.length) % BOT_COLORS.length] ?? "#8b8ef5";
  const flat = (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cn("shrink-0 overflow-visible", working && "team-bot-working-body", className)}
      data-bot-avatar=""
      data-bot-working={working ? "" : undefined}
    >
      {shape.draw(color)}
      <g className={working ? "team-bot-working-eyes" : undefined}>
        <rect x="33" y={shape.eyes - 11} width="11" height="22" rx="5.5" fill="#111114" />
        <rect x="56" y={shape.eyes - 11} width="11" height="22" rx="5.5" fill="#111114" />
      </g>
    </svg>
  );
  if (size < CHARACTER_MIN || !canDrawCharacter()) return flat;
  return (
    <Suspense fallback={flat}>
      <LazyTeamBotCharacterMark
        name={name}
        appearance={appearance}
        size={size}
        working={working}
        animate={animate}
        flat={flat}
        className={className}
      />
    </Suspense>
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

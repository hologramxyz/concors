import { ColorThemeSettings } from "./color-theme-settings";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useContext } from "react";
import { cn } from "cn";
import { CompactLayoutContext } from "@/components/compact-layout";
import { BOT_PLACEMENTS, useBotPlacement, type BotPlacement } from "@/team/bot-placement";
import { SettingsChoice } from "./settings-choice";
import { THEME_PREFERENCES, type ThemePreference } from "@/theme/use-theme";
import { CORNER_STYLES, type CornerStyle } from "@/theme/use-corner-style";
import { Row, Section, SettingsCard } from "@/views/settings-primitives";

interface AppearanceSettingsProps {
  readonly theme: ThemePreference;
  readonly onSetTheme: (theme: ThemePreference) => void;
  readonly cornerStyle: CornerStyle;
  readonly onSetCornerStyle: (style: CornerStyle) => void;
}

const THEME_LABEL: Record<ThemePreference, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;

const CORNER_OPTIONS = {
  square: { label: "Square", radius: "0px" },
  subtle: { label: "Slightly rounded", radius: "4px" },
  rounded: { label: "Rounded", radius: "10px" },
} satisfies Record<CornerStyle, { label: string; radius: string }>;

const PLACEMENT_OPTIONS = {
  top: { label: "Top right", description: "Chats open in a full-height sidebar." },
  float: { label: "Bottom right", description: "Chats float in the corner, several at once." },
} satisfies Record<BotPlacement, { label: string; description: string }>;

const sampleDot = "size-1 rounded-full bg-fg-primary";
const sampleChat = "rounded-t-ds-xs bg-fill-active";
// A window in small: where the bots are, and the shape their chats take.
function PlacementSample({ placement, active }: { placement: BotPlacement; active: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-placement-preview={placement}
      className={cn(
        "relative flex h-12 overflow-hidden rounded-md border bg-surface-sunken",
        active && "border-fg-primary",
      )}
    >
      {placement === "top" ? (
        <>
          <span className="absolute inset-y-0 right-0 w-1/3 bg-fill-active" />
          <span className="absolute top-1.5 right-1.5 flex gap-1">
            <span className={sampleDot} />
            <span className={sampleDot} />
            <span className={sampleDot} />
          </span>
        </>
      ) : (
        <>
          <span className="absolute right-4 bottom-0 flex h-2/3 w-3/5 gap-1">
            <span className={cn(sampleChat, "flex-1")} />
            <span className={cn(sampleChat, "flex-1")} />
          </span>
          <span className="absolute right-1.5 bottom-1.5 flex flex-col gap-0.5">
            <span className={sampleDot} />
            <span className={sampleDot} />
            <span className={sampleDot} />
          </span>
        </>
      )}
    </span>
  );
}

function BotPlacementSettings() {
  const { placement, setPlacement } = useBotPlacement();
  // A phone has one place for its bots, in its header.
  if (useContext(CompactLayoutContext)) return null;
  return (
    <Section
      title="Bot placement"
      description="Choose where your bots sit and how their chats open."
    >
      <fieldset>
        <legend className="sr-only">Bot placement</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {BOT_PLACEMENTS.map((value) => {
            const active = value === placement;
            return (
              <label
                key={value}
                className="group relative min-w-0 cursor-pointer rounded-lg border p-2 transition-colors hover:bg-muted/70 has-focus-visible:ring-1 has-focus-visible:ring-ring"
              >
                <input
                  className="sr-only"
                  type="radio"
                  name="bot-placement"
                  aria-label={PLACEMENT_OPTIONS[value].label}
                  aria-description={PLACEMENT_OPTIONS[value].description}
                  checked={active}
                  onChange={() => setPlacement(value)}
                />
                <PlacementSample placement={value} active={active} />
                <span className="mt-2 flex items-center gap-2 px-1 text-sm font-medium">
                  <span className="truncate">{PLACEMENT_OPTIONS[value].label}</span>
                  {active && (
                    <Check className="ml-auto size-ds-icon-sm shrink-0" aria-hidden="true" />
                  )}
                </span>
                <span aria-hidden="true" className="block px-1 pb-1 text-xs text-fg-secondary">
                  {PLACEMENT_OPTIONS[value].description}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </Section>
  );
}

export function AppearanceSettings({
  theme,
  onSetTheme,
  cornerStyle,
  onSetCornerStyle,
}: AppearanceSettingsProps) {
  return (
    <>
      <Section title="Theme">
        <SettingsCard>
          <Row label="Interface theme">
            <SettingsChoice
              label="Theme"
              value={theme}
              options={THEME_PREFERENCES.map((value) => {
                const Icon = THEME_ICON[value];
                return { value, label: THEME_LABEL[value], icon: <Icon aria-hidden="true" /> };
              })}
              onChange={onSetTheme}
            />
          </Row>
        </SettingsCard>
      </Section>
      <BotPlacementSettings />
      <ColorThemeSettings />
      <Section title="Interface">
        <SettingsCard className="p-4">
          <fieldset>
            <legend className="mb-3 text-sm font-medium">Corner style</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {CORNER_STYLES.map((style) => (
                <label
                  key={style}
                  className="flex cursor-pointer flex-row items-center gap-3 rounded-lg border px-3 py-3 hover:bg-muted/70 has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-1 has-focus-visible:ring-ring sm:flex-col sm:py-4 sm:text-center"
                >
                  <input
                    type="radio"
                    name="corner-style"
                    value={style}
                    checked={style === cornerStyle}
                    onChange={() => onSetCornerStyle(style)}
                    className="sr-only"
                  />
                  {/* These samples retain each option's shape so the choices stay recognizable. */}
                  <span
                    aria-hidden="true"
                    data-corner-preview={style}
                    className="h-8 w-12 shrink-0 border border-current text-muted-foreground"
                    style={{ borderRadius: CORNER_OPTIONS[style].radius }}
                  />
                  <span className="text-xs font-medium">{CORNER_OPTIONS[style].label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </SettingsCard>
      </Section>
    </>
  );
}

import { mobileThemeBackground, type ColorTheme } from "@concors/protocol";
import { resolveSemantic } from "@/design-system/tokens";
import { syntaxPalette } from "./syntax-palette";
import { terminalPalette } from "./terminal-palette";

/**
 * A colour theme mapped onto the design system's semantic tokens (design-system/tokens.ts), as
 * `--ds-*` names without the leading dashes. Explicit mapping keeps custom files from changing
 * layout or loading external CSS. The default Concors theme sets none: the tokens' own values are
 * its look (Soft with the Signal palette). The older names (`--background`, `--primary`…) are
 * aliases of these in styles.css, so screens still reading them follow the theme too.
 */
export function colorThemeTokens(
  theme: ColorTheme,
  mode: "light" | "dark",
  compact = false,
): Record<string, string> {
  const codeTokens: Record<string, string> = {};
  for (const [name, color] of Object.entries(terminalPalette(theme, mode, compact)))
    codeTokens[`terminal-${name}`] = color;
  for (const [name, color] of Object.entries(syntaxPalette(theme, mode)))
    codeTokens[`syntax-${name}`] = color;
  if (theme.id === "concors")
    return compact
      ? {
          ...codeTokens,
          // The phone's work area matches the native shell around it (a protocol value).
          "ds-surface": mobileThemeBackground(theme, mode),
        }
      : {
          ...codeTokens,
          // Terminals share the chat's surface: the design system's, not the protocol's older paper.
          "terminal-background": resolveSemantic(mode).surface,
        };
  const c = theme[mode];
  const tokens: Record<string, string> = {
    "ds-canvas": c.sidebar,
    "ds-surface": c.background,
    "ds-surface-raised": c.surface,
    "ds-glass-solid": c.surface,
    "ds-text-ink": c.foreground,
    "ds-text-primary": c.foreground,
    "ds-text-secondary": c.mutedForeground,
    "ds-text-tertiary": c.mutedForeground,
    "ds-link": c.accent,
    // A theme's accent colours its primary actions and focus, with its own text colour on it.
    // The attention yellow is the design system's own and no theme changes it.
    "ds-action": c.accent,
    "ds-action-hover": `color-mix(in srgb, ${c.accent} 88%, ${c.accentForeground})`,
    "ds-action-pressed": `color-mix(in srgb, ${c.accent} 80%, ${c.accentForeground})`,
    "ds-text-on-action": c.accentForeground,
    "ds-focus-ring": c.accent,
    "ds-selected": c.foreground,
    "ds-on-selected": c.background,
    "ds-border-default": c.border,
    "ds-border-subtle": c.border,
    "ds-border-control": c.border,
    "ds-fill-hover": c.muted,
    "ds-selection": c.selection,
    // A theme's accent also stays the older primary pair, so everything that drew in a theme's
    // accent before (status marks, links in some screens) still does.
    primary: c.accent,
    "primary-foreground": c.accentForeground,
    ...codeTokens,
  };
  return tokens;
}
export function applyColorTheme(theme: ColorTheme, mode: "light" | "dark", compact = false) {
  const root = document.documentElement;
  const tokens = colorThemeTokens(theme, mode, compact);
  for (const [key, color] of Object.entries(tokens)) root.style.setProperty(`--${key}`, color);
  root.dataset["colorTheme"] = theme.id;
  if (!compact) {
    // Before the stylesheet loads, the startup screen paints these; for Concors they are the
    // tokens' own surface and text (design-system/tokens.ts).
    const background = tokens["ds-surface"] ?? (mode === "dark" ? "#1a1a1a" : "#eaebed");
    const foreground = tokens["ds-text-primary"] ?? (mode === "dark" ? "#ededed" : "#121212");
    root.style.setProperty("--startup-background", background);
    root.style.setProperty("--startup-foreground", foreground);
    try {
      localStorage.setItem(
        "concors.startup-appearance.v1",
        JSON.stringify({ id: theme.id, mode, background, foreground }),
      );
    } catch {
      /* The current window still uses its selected appearance. */
    }
  }
  return () => {
    for (const key of Object.keys(tokens)) root.style.removeProperty(`--${key}`);
    delete root.dataset["colorTheme"];
    if (!compact) {
      root.style.removeProperty("--startup-background");
      root.style.removeProperty("--startup-foreground");
    }
  };
}

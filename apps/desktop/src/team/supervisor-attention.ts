import { useEffect, useLayoutEffect, useState } from "react";
import { attentionVars } from "./attention-colour";

type Appearance = Record<string, unknown> | null | undefined;

/**
 * Supervisor's saved look. No version stores one yet, so this is undefined and attention keeps the
 * default Supervisor's yellow, which the tokens hold. The one place a saved look plugs in.
 */
const savedAppearance = (): Appearance => undefined;

/**
 * Attention in the app, all of it, in Supervisor's colour: sets the attention tokens (styles.css) on
 * the document, where menus and dialogs read them too, and again when the colour changes.
 */
export function useSupervisorAttention(appearance: Appearance = savedAppearance()) {
  const [loaded, setLoaded] = useState<readonly [number, number, number] | null>(null);
  const rgb = appearance ? loaded : null;
  useEffect(() => {
    if (!appearance) return;
    let live = true;
    // The palettes come with the character module, so only a saved look loads it.
    void import("./bot-palette").then(({ supervisorRgb }) => {
      if (live) setLoaded(supervisorRgb(appearance));
    });
    return () => {
      live = false;
    };
  }, [appearance]);
  useLayoutEffect(() => {
    if (!rgb) return;
    const root = document.documentElement;
    const vars = Object.entries(attentionVars(rgb));
    for (const [name, value] of vars) root.style.setProperty(name, value);
    root.dataset["attentionColour"] = "";
    return () => {
      for (const [name] of vars) root.style.removeProperty(name);
      delete root.dataset["attentionColour"];
    };
  }, [rgb]);
}

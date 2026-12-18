import { resolveSemantic } from "../../../desktop/src/design-system/tokens";

/**
 * The status colours for SwiftUI, which cannot read the webview's CSS variables: the shared tokens'
 * own values, so a change in tokens.ts reaches the phone too. Attention is the token's default, the
 * Supervisor's yellow; no version saves another look yet (desktop's team/supervisor-attention.ts).
 */
const colors = (mode: "light" | "dark") => {
  const token = resolveSemantic(mode);
  return {
    /** Waiting for the person. */
    attention: token["attention-mark"],
    failed: token["status-danger-mark"],
    done: token["status-success-mark"],
    warning: token["status-warning-mark"],
    /** Words rather than a mark, so 4.5:1. */
    errorText: token["status-danger"],
  };
};

const byMode = { light: colors("light"), dark: colors("dark") };

export const statusColors = (dark: boolean) => byMode[dark ? "dark" : "light"];

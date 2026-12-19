import type { ReactNode } from "react";
import { LucideProvider } from "lucide-react";

/**
 * The icon system's defaults for every lucide icon: the 1.5 stroke and, where nothing else sizes
 * it, 16px (design-system/tokens.ts: size.icon-md). The stroke stays 1.5px at every size: icons
 * are sized by class rather than by their size prop, so styles.css draws their strokes without
 * scaling (vector-effect: non-scaling-stroke), which is what lucide's absoluteStrokeWidth does
 * for the size prop.
 */
export function IconProvider({ children }: { children: ReactNode }) {
  return (
    <LucideProvider size={16} strokeWidth={1.5}>
      {children}
    </LucideProvider>
  );
}

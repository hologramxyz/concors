import {
  Circle,
  Diamond,
  Hexagon,
  Network,
  Pentagon,
  Square,
  Triangle,
  type LucideProps,
} from "lucide-react";
import type { BotShape } from "./bot-shapes";

/** A Supervisor's icon, drawn as the other sidebar icons are. */
export function BotIcon({ shape, ...props }: { shape: BotShape } & LucideProps) {
  switch (shape) {
    case "circle":
      return <Circle {...props} />;
    case "square":
      return <Square {...props} />;
    case "triangle":
      return <Triangle {...props} />;
    case "diamond":
      return <Diamond {...props} />;
    case "hexagon":
      return <Hexagon {...props} />;
    case "pentagon":
      return <Pentagon {...props} />;
    default:
      return <Network {...props} />;
  }
}

import { Diamond, Hexagon, Pentagon, Square, Triangle, type LucideProps } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import type { BotShape } from "./bot-shapes";

/**
 * A Supervisor's mark, in the current text colour: the logo mark for the original, a solid shape
 * for each bot, filled with the colour its outline is drawn in.
 */
export function BotIcon({ shape, ...props }: { shape: BotShape } & LucideProps) {
  const solid = { ...props, fill: "currentColor", "data-bot-mark": shape } as LucideProps;
  switch (shape) {
    case "square":
      return <Square {...solid} />;
    case "triangle":
      return <Triangle {...solid} />;
    case "diamond":
      return <Diamond {...solid} />;
    case "hexagon":
      return <Hexagon {...solid} />;
    case "pentagon":
      return <Pentagon {...solid} />;
    default:
      return (
        <span
          role={props["aria-label"] ? "img" : undefined}
          aria-label={props["aria-label"]}
          aria-hidden={props["aria-hidden"]}
          data-bot-mark="supervisor"
          className="flex shrink-0 items-center"
        >
          <BrandMark className={props.className ?? ""} />
        </span>
      );
  }
}

import { lazy, Suspense, type ComponentProps } from "react";
import { BotIcon } from "./bot-icon";
import { useSupervisorIdentity } from "./supervisor-identity";

/** The character package's views, loaded only when a character is shown or chosen. */
const views = () => import("./character-views");
const Mark = lazy(() => views().then((module) => ({ default: module.CharacterMark })));
const Figure = lazy(() => views().then((module) => ({ default: module.CharacterFigure })));
const Dialog = lazy(() => views().then((module) => ({ default: module.CustomizeDialog })));

type IconProps = Omit<ComponentProps<typeof BotIcon>, "shape">;

/**
 * The Supervisor's avatar at a small size (a sidebar row, a mention): its chosen character, still,
 * or its own avatar while none is chosen or the character is still loading.
 */
export function SupervisorMark({ size, className, ...icon }: IconProps & { size: number }) {
  const { look } = useSupervisorIdentity();
  const own = <BotIcon shape="supervisor" className={className} {...icon} />;
  if (!look) return own;
  return (
    <Suspense fallback={own}>
      <Mark look={look} size={size} className={className} fallback={own} />
    </Suspense>
  );
}

/**
 * The Supervisor large, at the top of its page: its chosen character, alive, or its own animated
 * avatar while none is chosen, while the character loads, or where WebGL is missing.
 */
export function SupervisorFigure({
  size,
  working,
  className,
}: {
  size: number;
  working: boolean;
  className?: string;
}) {
  const { look } = useSupervisorIdentity();
  const own = (
    <BotIcon
      shape="supervisor"
      animate
      working={working}
      className={className}
      aria-hidden="true"
    />
  );
  if (!look) return own;
  return (
    <Suspense fallback={own}>
      <Figure look={look} size={size} working={working} fallback={own} />
    </Suspense>
  );
}

/** The customize dialog, loaded as it opens. */
export function CustomizeSupervisorDialog({ onClose }: { onClose: () => void }) {
  const identity = useSupervisorIdentity();
  return (
    <Suspense fallback={null}>
      <Dialog identity={identity} onClose={onClose} />
    </Suspense>
  );
}

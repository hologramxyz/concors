import { BotCharacter } from "@/bots/bot-character";
import { BotLabel } from "@/bots/bot-label";
import { SUPERVISOR_LOOK } from "@/bots/character";
import { Button } from "@/components/ui/button";

/** The Supervisor's own character, the yellow one no other bot wears. */
export function SupervisorFace({ width = 20, live = false }: { width?: number; live?: boolean }) {
  return <BotCharacter look={SUPERVISOR_LOOK} width={width} live={live} />;
}

/** "Supervisor", with its face before it and "Bot" after it, as a bot's pane header names it. */
export function SupervisorTitle({ live = false }: { live?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <SupervisorFace width={22} live={live} />
      <span className="min-w-0 truncate">Supervisor</span>
      <BotLabel />
    </span>
  );
}

/**
 * Opens the Supervisor's chat from Overview: its title bar on desktop, its header on a phone. As
 * tall as the other buttons in a title bar, such as Share, so the row keeps its height whether it
 * shows or not.
 */
export function SupervisorAskButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 min-h-0 shrink-0 py-0"
      aria-label="Ask Supervisor"
      title="Ask Supervisor"
      onClick={onClick}
    >
      <SupervisorFace width={18} />
      {/* A narrow title bar keeps the face, so the page's title beside it stays readable. */}
      <span className="@max-md:sr-only">Ask Supervisor</span>
    </Button>
  );
}

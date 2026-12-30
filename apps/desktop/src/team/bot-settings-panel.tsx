import { useContext, type ReactNode, type RefObject } from "react";
import { Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogTrigger,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { EdgeFade } from "@/components/ui/edge-fade";
import { BotSettingsInPane } from "./bot-settings-pane";
import { useStacked } from "./two-pane-dialog";

const heading =
  "flex shrink-0 items-center gap-2 px-5 py-4 pr-14 group-data-[mobile-drawer]/settings:pl-0";
const named = "min-w-0 truncate border-l pl-2.5 text-ui text-muted-foreground";

export function BotSettingsPanel({
  name,
  disabled,
  trigger = true,
  children,
}: {
  name: string;
  disabled?: boolean;
  /** Its Settings button. Without it the settings open from elsewhere: the header's pencil. */
  trigger?: boolean;
  children: ReactNode;
}) {
  const { stacked } = useStacked();
  if (useContext(BotSettingsInPane))
    return (
      // No heading: the dialog has its title, and the bot is the one selected in its list. Beside
      // that list, the pane's top right corner is under the dialog's Close button.
      <section
        aria-label={"Bot settings " + name}
        data-pane={stacked ? "stacked" : "beside"}
        className="group/settings flex min-h-0 min-w-0 flex-1 flex-col text-sm"
      >
        {children}
      </section>
    );
  return (
    <>
      {trigger && (
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            disabled={disabled}
            size="md"
            aria-label="Bot settings"
            title="Bot settings"
            className="max-sm:px-1.5"
          >
            <Settings />
            <span className="max-sm:hidden">Settings</span>
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        closeLabel="Close bot settings"
        className="group/settings right-0 left-auto h-dvh max-h-dvh w-full max-w-[420px] translate-x-0 gap-0 overflow-hidden rounded-none p-0 sm:right-2 sm:h-[calc(100dvh-1rem)] sm:rounded-ds-xl"
      >
        <div className={heading}>
          <DialogTitle className="shrink-0">Bot settings</DialogTitle>
          <DialogDescription className={named}>{name}</DialogDescription>
        </div>
        {children}
      </DialogContent>
    </>
  );
}

/** Around what scrolls in a bot's settings: as a pane it fades at its edges, as other panes do. */
export function BotSettingsFade({
  scroller,
  children,
}: {
  scroller: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  if (!useContext(BotSettingsInPane)) return children;
  return (
    // A tab that is not showing takes its wrapper with it.
    <EdgeFade scroller={scroller} className="flex-1 has-[>[data-state=inactive]]:hidden">
      {children}
    </EdgeFade>
  );
}

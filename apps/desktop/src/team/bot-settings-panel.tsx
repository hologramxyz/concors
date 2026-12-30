import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogTrigger,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { EdgeFade } from "@/components/ui/edge-fade";
import { BotSettingsInPane, type BotSettingsPane } from "./bot-settings-pane";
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
        // The panel is the raised surface itself, so the blocks on it are a fill.
        className="group/settings right-0 left-auto h-dvh max-h-dvh w-full max-w-[420px] translate-x-0 gap-0 overflow-hidden rounded-none p-0 **:data-settings-card:bg-fill-control sm:right-2 sm:h-[calc(100dvh-1rem)] sm:rounded-ds-xl"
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

/**
 * The settings of one bot as a pane, and what they open: a sub-view lies over them, so going back
 * finds the tab, its scroll and anything typed as they were.
 */
export function BotSettingsPaneHost({
  onSubView,
  children,
}: {
  onSubView: BotSettingsPane["onSubView"];
  children: ReactNode;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const pane = useMemo(() => ({ host, onSubView }), [host, onSubView]);
  return (
    <BotSettingsInPane value={pane}>
      {/* Both in one cell, which is as tall as the taller. Hidden, the settings keep their scroll. */}
      <div className="group/pane grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] *:[grid-area:1/1]">
        <div className="flex min-h-0 flex-col group-has-[>[data-bot-sub-view]>*]/pane:invisible">
          {children}
        </div>
        <div ref={setHost} data-bot-sub-view="" className="flex min-h-0 flex-col empty:hidden" />
      </div>
    </BotSettingsInPane>
  );
}

/** What a bot's settings open, in Manage bots: it takes the pane, under a row that goes back. */
export function BotSettingsSubView({
  label,
  busy = false,
  scroll = true,
  onBack,
  children,
}: {
  /** What it is, for assistive tech: the pane has no title of its own. */
  label: string;
  /** It is saving, and stays until that is done. */
  busy?: boolean;
  /** Off for what has its own part that scrolls. */
  scroll?: boolean;
  onBack: () => void;
  children: ReactNode;
}) {
  const pane = useContext(BotSettingsInPane);
  const view = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const onSubView = pane?.onSubView;
  useEffect(() => {
    onSubView?.(() => {
      if (!busy) onBack();
    });
  });
  useEffect(() => () => onSubView?.(null), [onSubView]);
  useEffect(() => {
    const from = document.activeElement;
    view.current?.focus({ preventScroll: true });
    return () => {
      // Back to what opened it. Leaving drops the focus on the dialog or the page, which are around
      // it; anywhere else (another bot), the person put it there.
      if (from instanceof HTMLElement && document.activeElement?.contains(from))
        from.focus({ preventScroll: true });
    };
  }, []);
  if (!pane?.host) return null;
  return createPortal(
    <section
      ref={view}
      tabIndex={-1}
      aria-label={label}
      className="flex min-h-0 flex-1 flex-col text-ui outline-none"
    >
      <Button
        type="button"
        variant="ghost"
        className="mx-ds-5 mt-ds-5 mb-ds-3 self-start text-fg-secondary"
        disabled={busy}
        onClick={onBack}
      >
        <ArrowLeft />
        Back
      </Button>
      {scroll ? (
        <EdgeFade scroller={scroller} className="flex-1">
          <div
            ref={scroller}
            className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-ds-5 pt-px pb-ds-5"
          >
            {children}
          </div>
        </EdgeFade>
      ) : (
        children
      )}
    </section>,
    pane.host,
  );
}

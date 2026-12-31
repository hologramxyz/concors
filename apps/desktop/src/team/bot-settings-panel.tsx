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
import { cn } from "cn";
import { OverlayScrollbar } from "@/agents/overlay-scrollbar";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogTrigger,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { EdgeFade } from "@/components/ui/edge-fade";
import { fieldLabel, fieldStack } from "@/components/ui/form-field";
import { settingsInset, settingsRow } from "@/views/settings-classes";
import { EvenTitleRows } from "@/views/even-title-rows";
import { SettingsCard } from "@/views/settings-primitives";
import { BotSettingsInPane, useLeaveOnEscape, type BotSettingsPane } from "./bot-settings-pane";
import { useStacked } from "./two-pane-dialog";

const heading =
  "flex shrink-0 items-center gap-2 px-5 py-4 pr-14 group-data-[mobile-drawer]/settings:pl-0";
const named = "min-w-0 truncate border-l pl-2.5 text-ui text-muted-foreground";

export function BotSettingsPanel({
  name,
  disabled,
  trigger = true,
  header,
  children,
}: {
  name: string;
  disabled?: boolean;
  /** Its Settings button. Without it the settings open from elsewhere: the header's pencil. */
  trigger?: boolean;
  /** Its BotHeader, for where the settings are a pane. The panel has a heading of its own. */
  header?: ReactNode;
  children: ReactNode;
}) {
  const { stacked } = useStacked();
  if (useContext(BotSettingsInPane))
    return (
      <section
        aria-label={"Bot settings " + name}
        data-pane={stacked ? "stacked" : "beside"}
        className="group/settings flex min-h-0 min-w-0 flex-1 flex-col text-sm"
      >
        {header}
        <EvenTitleRows value>{children}</EvenTitleRows>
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
    <BotSettingsScroll scroller={scroller} className="flex-1 has-[>[data-state=inactive]]:hidden">
      {children}
    </BotSettingsScroll>
  );
}

/**
 * Around each scroller of a pane. Its scrollbar is drawn over the pane's edge and takes no width, so
 * blocks have the same edges whether or not what they are in scrolls.
 */
export function BotSettingsScroll({
  scroller,
  className,
  children,
}: {
  scroller: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <EdgeFade
      scroller={scroller}
      className={cn("*:[scrollbar-width:none] *:[&::-webkit-scrollbar]:hidden", className)}
    >
      {children}
      <OverlayScrollbar target={scroller} />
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
        <div
          ref={setHost}
          data-bot-sub-view=""
          // One opened from another lies over it, as the first does over the settings.
          className="grid min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] *:[grid-area:1/1] *:not-last:invisible empty:hidden"
        />
      </div>
    </BotSettingsInPane>
  );
}

/** What a bot's settings open, in Manage bots: it takes the pane, under a row that goes back. */
export function BotSettingsSubView({
  title,
  busy = false,
  scroll = true,
  error,
  footer,
  onBack,
  children,
}: {
  /** In the row with Back: the words of the control that opened it. */
  title: string;
  /** It is saving, and stays until that is done. */
  busy?: boolean;
  /** Off for what has its own part that scrolls. */
  scroll?: boolean;
  /** What went wrong, beside the button that tried it. */
  error?: string | undefined;
  /** The button that confirms it, kept in view at the bottom right. */
  footer?: ReactNode;
  onBack: () => void;
  children: ReactNode;
}) {
  const pane = useContext(BotSettingsInPane);
  const view = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useLeaveOnEscape(true, () => {
    if (!busy) onBack();
  });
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
      aria-label={title}
      className="flex min-h-0 flex-1 flex-col text-ui outline-none"
    >
      {/* What is under it starts 20 below, as a tab's content does under the tabs. The title is
          centred in the pane, between two sides that are each at least as wide as Back: that also
          keeps it clear of the dialog's Close button, over the pane's top right corner. */}
      <div className="grid shrink-0 grid-cols-[minmax(76px,1fr)_minmax(0,auto)_minmax(76px,1fr)] items-center px-ds-5 pt-ds-5">
        <Button
          type="button"
          variant="ghost"
          className="justify-self-start text-fg-secondary"
          disabled={busy}
          onClick={onBack}
        >
          <ArrowLeft />
          Back
        </Button>
        <h3 className="min-w-0 truncate font-medium">{title}</h3>
      </div>
      {scroll ? (
        <BotSettingsScroll scroller={scroller} className="flex-1">
          <div
            ref={scroller}
            className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-ds-5"
          >
            {children}
          </div>
        </BotSettingsScroll>
      ) : (
        children
      )}
      {footer && (
        <div className="flex shrink-0 items-center justify-end gap-ds-3 px-ds-5 pt-ds-2 pb-ds-5">
          {error && (
            <p role="alert" className="min-w-0 flex-1 wrap-anywhere text-status-danger">
              {error}
            </p>
          )}
          {footer}
        </div>
      )}
    </section>,
    pane.host,
  );
}

/** A block of fields, in a pane: one under the other, the same way apart in every block. */
export function BotSettingsFields({ children }: { children: ReactNode }) {
  return (
    <SettingsCard className="shrink-0">
      <div className={cn(fieldStack, settingsInset)}>{children}</div>
    </SettingsCard>
  );
}

/** One value of a bot, in a pane: its label on the left and what it is on the right. */
export function BotSettingsRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={settingsRow}>
      <BotSettingsRowContent label={label}>{children}</BotSettingsRowContent>
    </div>
  );
}

/** What such a row holds, for one that is a button. */
export function BotSettingsRowContent({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className={cn("shrink-0", fieldLabel)}>{label}</span>
      <span className="ml-auto flex min-w-0 items-center gap-ds-2 wrap-anywhere text-fg-primary">
        {children}
      </span>
    </>
  );
}

/** What using a bot costs, in a pane: under the last block of what it is about. */
export function BotSettingsNote({ children }: { children: ReactNode }) {
  return (
    <p data-bot-note="" className="mt-ds-3 text-xs leading-relaxed text-fg-secondary">
      {children}
    </p>
  );
}

/** A sub-view's helper line, over the block it is about. */
export function BotSubViewHelp({ children }: { children: ReactNode }) {
  return <p className="mb-ds-3 text-xs text-fg-secondary">{children}</p>;
}

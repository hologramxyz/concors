import { useEffect, useRef, useState, type ReactNode } from "react";
import { Play } from "lucide-react";
import { cn } from "cn";
import { START_OPTIONS, startOptionAfter, type StartOptionId } from "./start-options";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Tabs for the ways to start, each with a looping clip beside what it asks for. Tabs never change
 * by themselves, so nothing typed is hidden. With reduced motion, a clip plays only when asked.
 */
export function StartTabs({
  selected,
  onSelect,
  children,
}: {
  selected: StartOptionId;
  onSelect: (id: StartOptionId) => void;
  /** What the selected tab asks for, beside its clip. */
  children: ReactNode;
}) {
  const [still] = useState(prefersReducedMotion);
  const [playing, setPlaying] = useState(!still);
  const [time, setTime] = useState(0);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const option = startOptionAfter(selected, 0);
  const current = option.steps.findLastIndex((step) => time >= step.at);

  useEffect(() => {
    const element = videos.current[START_OPTIONS.findIndex((item) => item.id === selected)];
    if (!element || !playing) return;
    element.currentTime = 0;
    // Autoplay can be refused; the poster stays and the play button shows instead.
    void element.play().catch((cause: unknown) => {
      // Leaving the tab pauses a clip that was still starting, which is not a refusal.
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setPlaying(false);
    });
    return () => element.pause();
  }, [selected, playing]);

  const choose = (id: StartOptionId) => {
    onSelect(id);
    setTime(0);
    setPlaying(!still);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = startOptionAfter(selected, step);
    choose(next.id);
    tabs.current[START_OPTIONS.indexOf(next)]?.focus();
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label="Ways to start"
        onKeyDown={onKeyDown}
        className="flex gap-ds-6"
      >
        {START_OPTIONS.map((item, position) => (
          <button
            key={item.id}
            ref={(element) => {
              tabs.current[position] = element;
            }}
            type="button"
            role="tab"
            id={`start-tab-${item.id}`}
            aria-selected={item.id === selected}
            aria-controls="start-panel"
            tabIndex={item.id === selected ? 0 : -1}
            onClick={() => choose(item.id)}
            className={cn(
              "h-8 border-b-2 text-ui font-medium transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:rounded-ds-sm focus-visible:ring-1 focus-visible:ring-focus",
              item.id === selected
                ? "border-fg-primary text-fg-primary"
                : "border-transparent text-fg-secondary hover:text-fg-primary",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        id="start-panel"
        role="tabpanel"
        aria-labelledby={`start-tab-${option.id}`}
        className="grid gap-ds-6 pt-ds-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]"
      >
        <figure className="min-w-0">
          <div className="relative aspect-[4/3] overflow-hidden rounded-ds-lg bg-surface-sunken">
            {playing ? (
              // Every clip stays loaded, so changing tabs never flashes an empty panel.
              START_OPTIONS.map((item, position) => (
                <video
                  key={item.id}
                  ref={(element) => {
                    videos.current[position] = element;
                  }}
                  src={item.video}
                  poster={item.poster}
                  preload="auto"
                  muted
                  playsInline
                  loop
                  aria-hidden={item.id !== selected}
                  aria-label={`${item.label}: ${item.useCase}`}
                  onTimeUpdate={(event) => {
                    if (item.id === selected) setTime(event.currentTarget.currentTime);
                  }}
                  className={cn(
                    "absolute inset-0 size-full object-cover",
                    item.id !== selected && "invisible",
                  )}
                />
              ))
            ) : (
              <button
                type="button"
                onClick={() => setPlaying(true)}
                aria-label={`Play ${option.label}`}
                className="group relative block size-full outline-none focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset"
              >
                <img src={option.poster} alt="" className="size-full object-cover" />
                <span className="absolute inset-0 flex items-center justify-center bg-scrim">
                  <span className="flex size-(--ds-size-touch) items-center justify-center rounded-ds-pill ds-glass text-fg-primary transition-transform duration-(--ds-motion-duration-fast) ease-ds-out group-hover:scale-105 motion-reduce:group-hover:scale-100">
                    <Play className="size-ds-icon-md translate-x-px" aria-hidden="true" />
                  </span>
                </span>
              </button>
            )}
          </div>
          {/* One line and three steps on every tab, so changing tabs never moves the page. */}
          <figcaption className="mt-ds-3 min-h-[72px] text-xs leading-relaxed text-fg-secondary">
            <p>{option.useCase}</p>
            <ol className="mt-ds-2 grid grid-cols-3 gap-ds-3">
              {option.steps.map((step, index) => (
                <li
                  key={step.title}
                  aria-current={index === current ? "step" : undefined}
                  className={cn(
                    "border-t-2 pt-ds-2 leading-snug transition-colors duration-(--ds-motion-duration-fast)",
                    index === current
                      ? "border-fg-primary text-fg-primary"
                      : "border-border-default",
                  )}
                >
                  <span className="font-medium">
                    {index + 1}. {step.title}
                  </span>
                  <br />
                  {step.text}
                </li>
              ))}
            </ol>
          </figcaption>
        </figure>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

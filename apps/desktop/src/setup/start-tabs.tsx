import { useEffect, useRef, useState, type ReactNode } from "react";
import { Play } from "lucide-react";
import { cn } from "cn";
import { MACHINE_DEMO, START_OPTIONS, startOptionAfter, type StartOptionId } from "./start-options";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

export function StartTabs({
  selected,
  onSelect,
  preview,
  children,
}: {
  selected: StartOptionId;
  onSelect: (id: StartOptionId) => void;
  preview: ReactNode;
  children: ReactNode;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = startOptionAfter(selected, step);
    onSelect(next.id);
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
            onClick={() => onSelect(item.id)}
            className="group flex h-8 items-center gap-ds-2 text-ui font-medium outline-none focus-visible:rounded-ds-sm focus-visible:ring-1 focus-visible:ring-focus"
          >
            <span
              className={cn(
                "flex h-full items-center border-b-2 transition-colors duration-(--ds-motion-duration-fast)",
                item.id === selected
                  ? "border-fg-primary text-fg-primary"
                  : "border-transparent text-fg-secondary group-hover:text-fg-primary",
              )}
            >
              {item.label}
            </span>
          </button>
        ))}
      </div>
      <div
        id="start-panel"
        role="tabpanel"
        aria-labelledby={`start-tab-${selected}`}
        className="grid gap-ds-6 pt-ds-4 md:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]"
      >
        {selected === "machine" ? <MachineDemo /> : preview}
        <div className="min-w-0">
          {selected === "machine" && (
            <>
              <h3 className="text-base font-medium text-fg-primary">{MACHINE_DEMO.headline}</h3>
              <p className="mt-ds-1 mb-ds-4 text-ui leading-relaxed text-fg-secondary">
                {MACHINE_DEMO.useCase}
              </p>
            </>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

function MachineDemo() {
  const option = MACHINE_DEMO;
  const [still] = useState(prefersReducedMotion);
  const [playing, setPlaying] = useState(!still);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const startAt = useRef(0);
  const video = useRef<HTMLVideoElement>(null);
  const current = option.steps.findLastIndex((step) => time >= step.at);

  useEffect(() => {
    const element = video.current;
    if (!element || !playing) return;
    element.currentTime = startAt.current;
    startAt.current = 0;
    void element.play().catch((cause: unknown) => {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setPlaying(false);
    });
    return () => element.pause();
  }, [playing]);

  const seek = (at: number) => {
    setTime(at);
    if (playing && video.current) video.current.currentTime = at;
    else {
      startAt.current = at;
      setPlaying(true);
    }
  };

  return (
    <figure className="min-w-0">
      <div className="relative aspect-[4/3] overflow-hidden rounded-ds-lg bg-surface-sunken">
        {playing ? (
          <video
            ref={video}
            src={option.video}
            poster={option.poster}
            muted
            playsInline
            loop
            aria-label={`${option.headline}. ${option.useCase}`}
            onTimeUpdate={(event) => {
              setTime(event.currentTarget.currentTime);
              setDuration(event.currentTarget.duration || 0);
            }}
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label="Play Your machine"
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
      <figcaption className="mt-ds-3">
        <ol className="grid grid-cols-3 gap-ds-3">
          {option.steps.map((step, index) => {
            const end = option.steps[index + 1]?.at ?? duration;
            const played =
              end > step.at ? Math.min(1, Math.max(0, (time - step.at) / (end - step.at))) : 0;
            return (
              <li key={step.title} aria-current={index === current ? "step" : undefined}>
                <button
                  type="button"
                  onClick={() => seek(step.at)}
                  className="group block w-full rounded-ds-sm text-left text-xs leading-snug text-fg-secondary outline-none focus-visible:ring-1 focus-visible:ring-focus"
                >
                  <span className="block h-0.5 overflow-hidden rounded-ds-pill bg-fill-active">
                    {/* The clip reports its time about four times a second; the bar glides between. */}
                    <span
                      className="block h-full origin-left bg-fg-primary transition-transform duration-[250ms] ease-linear motion-reduce:transition-none"
                      style={{ transform: `scaleX(${played})` }}
                    />
                  </span>
                  <span className="mt-ds-2 block text-ui font-medium">
                    <span
                      className={cn(
                        "transition-colors duration-(--ds-motion-duration-fast) group-hover:text-fg-primary",
                        index === current && "text-fg-primary",
                      )}
                    >
                      {step.title}
                    </span>
                  </span>
                  {step.text}
                </button>
              </li>
            );
          })}
        </ol>
      </figcaption>
    </figure>
  );
}

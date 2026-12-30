import { useContext, useRef, useState } from "react";
import type { TeamHome } from "@concors/api-client";
import { Check, ChevronDown, LayoutGrid, Search, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/ui/empty-state";
import { describeAuthError } from "@/auth/auth-state";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { botModelTrigger } from "@/components/bot-model-trigger";
import { BotSettingsInPane } from "./bot-settings-pane";
import { BotSettingsSubView } from "./bot-settings-panel";
import { ModelLogo } from "./model-logo";
import { shortModelName, useTeam } from "./state";
import { EdgeFade } from "@/components/ui/edge-fade";

const price = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
const context = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

// Always start from the server's ordered IDs. Descriptions can be missing on older servers.
function groupModels(home: TeamHome) {
  const models = home.models.map((id) => {
    const details = home.modelDetails?.find((entry) => entry.id === id);
    return {
      id,
      provider: details?.provider ?? (id.includes("/") ? id.slice(0, id.indexOf("/")) : "Other"),
      name: details?.name ?? shortModelName(id),
      details,
    };
  });
  const groups = new Map<string, typeof models>();
  for (const model of models) {
    const group = groups.get(model.provider);
    if (group) group.push(model);
    else groups.set(model.provider, [model]);
  }
  return [...groups];
}

export function ModelPicker({
  model,
  label,
  placement = "field",
  onSelect,
}: {
  model: string;
  label: string;
  placement?: "field" | "composer" | "settings";
  onSelect: (id: string) => void | Promise<void>;
}) {
  const { home } = useTeam();
  const mobile = useContext(CompactLayoutContext);
  const pane = useContext(BotSettingsInPane);
  const [open, setOpen] = useState(false);
  const info = home.data;
  if (!info?.models.length) return null;
  const retired = !info.models.includes(model);
  const name =
    info.modelDetails?.find((entry) => entry.id === model)?.name ?? shortModelName(model);
  const trigger = (
    <Button
      type="button"
      variant={placement === "composer" ? "ghost" : "outline"}
      size={placement === "composer" ? "sm" : "md"}
      aria-label={label}
      className={cn(
        "min-w-0 font-normal",
        placement === "composer" && botModelTrigger,
        placement === "settings" && "max-w-52",
        placement === "field" && "w-full",
      )}
      {...(pane && { onClick: () => setOpen(true) })}
    >
      {retired ? (
        <TriangleAlert aria-hidden="true" className="size-ds-icon-sm text-status-warning-mark" />
      ) : (
        <ModelLogo model={model} size={16} />
      )}
      <span className={cn("truncate", placement === "field" && "flex-1 text-left")}>
        {retired ? "Replace model" : name}
      </span>
      <ChevronDown className="size-ds-icon-xs shrink-0 opacity-60" />
    </Button>
  );
  const choices = (
    <ModelChoices
      home={info}
      current={model}
      choose={async (id) => {
        if (id !== model) await onSelect(id);
        setOpen(false);
      }}
    />
  );
  if (pane)
    return (
      <>
        {trigger}
        {open && (
          <BotSettingsSubView label="Choose a model" scroll={false} onBack={() => setOpen(false)}>
            {choices}
          </BotSettingsSubView>
        )}
      </>
    );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        size="wide"
        data-team-model-picker=""
        className="h-[min(50rem,90dvh)] gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          // Leave the list visible until the person explicitly taps search.
          if (mobile) event.preventDefault();
        }}
      >
        {choices}
      </DialogContent>
    </Dialog>
  );
}

function ModelChoices({
  home,
  current,
  choose,
}: {
  home: TeamHome;
  current: string;
  choose: (id: string) => Promise<void>;
}) {
  const pane = !!useContext(BotSettingsInPane);
  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const groups = groupModels(home);
  const query = search.toLowerCase().trim();
  const matches = groups.flatMap(([title, models]) => {
    if (provider && title !== provider) return [];
    const rows = models.filter((m) =>
      [m.name, m.id, title].some((value) => value.toLowerCase().includes(query)),
    );
    return rows.length ? [{ title, rows }] : [];
  });

  const Note = pane ? "p" : DialogDescription;
  const pick = async (id: string) => {
    setBusy(true);
    try {
      await choose(id);
    } catch (e) {
      setError(describeAuthError(e));
      setBusy(false);
    }
  };
  const filters = [
    { name: "", count: home.models.length, icon: <LayoutGrid className="size-ds-icon-sm" /> },
    ...groups.map(([name, models]) => ({
      name,
      count: models.length,
      icon: <ModelLogo model={models[0]?.id ?? name} size={20} />,
    })),
  ];
  return (
    <>
      <div data-model-search="" className={cn("space-y-3 border-b px-5", pane ? "pb-4" : "py-4")}>
        {!pane && <DialogTitle>Choose a model</DialogTitle>}
        {!home.models.includes(current) && (
          <p role="status" className="text-ui text-muted-foreground">
            This bot’s previous model is unavailable. Choose a replacement to resume chat and
            automations.
          </p>
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-ds-icon-sm -translate-y-1/2 text-fg-secondary" />
          <Input
            type="search"
            aria-label="Search models or providers"
            placeholder="Search models or providers…"
            className="pl-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "ArrowDown" || event.key === "Enter") {
                event.preventDefault();
                const first = list.current?.querySelector("button");
                if (event.key === "Enter") first?.click();
                else first?.focus();
              }
            }}
          />
        </div>
      </div>
      <div
        data-model-body=""
        className={cn("flex min-h-0 flex-1 flex-col", !pane && "sm:flex-row")}
      >
        <div
          role="group"
          aria-label="Providers"
          data-model-providers=""
          className={cn(
            "chat-scroll grid max-h-[45%] shrink-0 grid-cols-2 gap-1 overflow-x-hidden overflow-y-auto border-b bg-muted/25 p-2",
            // Beside the list where there is room for both; a pane is as narrow as a phone.
            !pane && "sm:flex sm:max-h-none sm:w-48 sm:flex-col sm:border-r sm:border-b-0 sm:p-3",
          )}
        >
          {filters.map(({ name, icon, count }) => (
            <button
              key={name}
              type="button"
              aria-pressed={provider === name}
              onClick={(event) => {
                setProvider(name);
                if (event.currentTarget.closest("[data-mobile-drawer]"))
                  event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-2 py-2 text-left text-ui hover:bg-muted aria-pressed:bg-foreground/10 aria-pressed:font-medium max-sm:first:col-span-2"
            >
              {icon}
              <span className="min-w-0 wrap-anywhere">{name || "All providers"}</span>
              <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                {count}
              </span>
            </button>
          ))}
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1 px-5 py-2 text-xs text-muted-foreground">
            <span className="flex-1">Model</span>
            <span className="hidden w-16 text-right sm:block">Context</span>
            <span className="w-16 text-right">Input</span>
            <span className="w-16 text-right">Output</span>
          </div>
          <EdgeFade
            // Each search and provider is a new list, from its top.
            key={JSON.stringify([query, provider])}
            scroller={list}
            className="flex-1"
          >
            <div
              ref={list}
              data-model-list=""
              className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3"
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const buttons = [...event.currentTarget.querySelectorAll("button")];
                const next =
                  buttons.indexOf(event.target as HTMLButtonElement) +
                  (event.key === "ArrowDown" ? 1 : -1);
                buttons[next]?.focus();
              }}
            >
              {matches.map(({ title, rows }) => (
                <section key={title} aria-label={title} className="mb-2">
                  <h3 className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-muted-foreground">
                    <ModelLogo model={rows[0]?.id ?? title} size={16} /> {title}
                  </h3>
                  {rows.map(({ id, name, details }) => (
                    <button
                      type="button"
                      key={id}
                      disabled={busy}
                      aria-pressed={id === current}
                      className="flex min-h-[36px] w-full items-center gap-ds-1 rounded-ds-md px-ds-3 py-ds-2 text-left text-ui transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus focus-visible:outline-none aria-pressed:bg-fill-active"
                      onClick={() => void pick(id)}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                        <span className="min-w-0 wrap-anywhere">{name}</span>
                        {id === current && <Check className="size-ds-icon-sm shrink-0" />}
                      </span>
                      <span className="hidden w-16 text-right text-xs text-muted-foreground tabular-nums sm:block">
                        {details ? context.format(details.contextWindow) : "—"}
                      </span>
                      <span className="w-16 text-right text-xs tabular-nums">
                        {details ? price.format(details.inputPerMillion) : "—"}
                      </span>
                      <span className="w-16 text-right text-xs tabular-nums">
                        {details ? price.format(details.outputPerMillion) : "—"}
                      </span>
                    </button>
                  ))}
                </section>
              ))}
              {!matches.length && (
                <EmptyState
                  raised
                  role="status"
                  className="h-full"
                  icon={<Search />}
                  title="No matching models"
                  action={
                    <Button
                      type="button"
                      size="xl"
                      onClick={() => {
                        setProvider("");
                        setSearch("");
                      }}
                    >
                      Clear filters
                    </Button>
                  }
                />
              )}
            </div>
          </EdgeFade>
        </div>
      </div>
      {error && (
        <p role="alert" className="px-5 py-2 text-ui text-destructive">
          {error}
        </p>
      )}
      <Note className="border-t px-5 py-3 text-xs text-fg-secondary">
        {home.modelDetails?.length
          ? "Estimated USD per 1M tokens, before the 10% usage fee. Actual rates may vary."
          : "This server does not provide price estimates."}
      </Note>
    </>
  );
}

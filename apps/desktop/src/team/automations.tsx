import { Field, fieldHelp, fieldLabel, fieldStack } from "@/components/ui/form-field";
import { Fragment, useContext, useEffect, useId, useState, type FormEvent } from "react";
import {
  CalendarClock,
  ChevronRight,
  Clock3,
  Pause,
  Play,
  Plus,
  Repeat,
  Trash2,
  Webhook,
} from "lucide-react";
import type { TeamAutomation, TeamAutomationCommand } from "@concors/api-client";
import { cn } from "cn";
import { EmptyState } from "@/components/ui/empty-state";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Details } from "@/components/ui/details";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useApiResource } from "@/data/api-resource";
import { settingsInset } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { BotSettingsInPane, useBotSettingsPrimary } from "./bot-settings-pane";
import { BotSettingsFields, BotSettingsNote, BotSettingsSubView } from "./bot-settings-panel";
import { CopyField } from "./copy-field";
import { Select, SelectOption } from "@/components/ui/select";

interface Chat {
  team: string;
  room: string;
  active: boolean;
}
type Trigger = TeamAutomation["trigger"];
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const intervals = [15, 30, 60, 120, 240, 360, 720, 1440];
const intervalLabel = (minutes: number) =>
  minutes === 60
    ? "Every hour"
    : minutes % 60
      ? "Every " + minutes + " minutes"
      : "Every " + minutes / 60 + " hours";
const dateLabel = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** When an automation runs, and for a daily one the timezone it keeps, shown apart by space. */
function scheduleLabel(trigger: Trigger): [string, string?] {
  if (trigger.kind === "webhook") return ["Incoming webhook"];
  if (trigger.kind === "interval") return [intervalLabel(trigger.minutes)];
  const label =
    trigger.days.join() === "1,2,3,4,5"
      ? "Weekdays"
      : trigger.days.length === 7
        ? "Every day"
        : trigger.days.map((d) => days[d - 1]).join(", ");
  return [label + " at " + trigger.time, trigger.timezone];
}

function AutomationForm({
  title,
  initial,
  busy,
  error,
  save,
  cancel,
}: {
  title: string;
  initial: TeamAutomation | null;
  busy: boolean;
  error: string;
  save: (command: TeamAutomationCommand) => void;
  cancel: () => void;
}) {
  // In Manage bots its rows are a settings block, and its view has the button that saves it.
  const pane = !!useContext(BotSettingsInPane);
  const id = useId();
  const Rows = pane ? BotSettingsFields : Fragment;
  const rule = initial?.trigger;
  const [url, setUrl] = useState(initial?.callbackUrl ?? "");
  const changed = (url.trim() || null) !== (initial?.callbackUrl ?? null);
  const keepsSecret = !!initial?.hasCallbackSecret && !changed;
  const [kind, setKind] = useState<Trigger["kind"]>(rule?.kind ?? "weekly");
  const [selected, setSelected] = useState(rule?.kind === "weekly" ? rule.days : [1, 2, 3, 4, 5]);
  const timezone =
    rule?.kind === "weekly" ? rule.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const readField = (name: string) => String(form.get(name) ?? "");
    const trigger: Trigger =
      kind === "weekly"
        ? { kind, days: selected, time: readField("time"), timezone }
        : kind === "interval"
          ? { kind, minutes: Number(readField("minutes")) }
          : { kind };
    const callbackUrl = readField("callbackUrl").trim() || null;
    const callbackSecret = readField("callbackSecret").trim();
    const clearCallback = changed && (!callbackUrl || !callbackSecret);
    save({
      kind: "save",
      ...(initial ? { id: initial.id } : {}),
      name: readField("name"),
      prompt: readField("prompt"),
      trigger,
      ...(callbackUrl !== (initial?.callbackUrl ?? null) ? { callbackUrl } : {}),
      ...(clearCallback || form.has("clearCallbackSecret")
        ? { callbackSecret: null }
        : callbackSecret
          ? { callbackSecret }
          : {}),
    });
  };
  const submitButton = (
    <Button
      type="submit"
      form={id}
      size={pane ? "lg" : "md"}
      disabled={busy || (kind === "weekly" && !selected.length)}
    >
      {initial ? "Save changes" : "Create automation"}
    </Button>
  );
  const form = (
    <form
      id={id}
      onSubmit={submit}
      className={cn("@container text-ui", !pane && "grid grid-cols-1 gap-4")}
    >
      <Rows>
        <Field label="Name">
          <Input
            name="name"
            required
            maxLength={80}
            defaultValue={initial?.name}
            placeholder="Morning briefing"
          />
        </Field>
        <Field label="Prompt">
          <Textarea
            name="prompt"
            required
            maxLength={3500}
            rows={4}
            defaultValue={initial?.prompt}
            placeholder="Summarize the latest notes and flag anything blocked since yesterday."
          />
        </Field>
        <div className={"grid min-w-0 grid-cols-1 gap-4"}>
          <fieldset className="min-w-0">
            <legend className={cn("mb-ds-2", fieldLabel)}>Trigger</legend>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {(
                [
                  { key: "weekly", label: "Schedule", Icon: CalendarClock },
                  { key: "interval", label: "Interval", Icon: Repeat },
                  { key: "webhook", label: "Webhook", Icon: Webhook },
                ] as const
              ).map(({ key, label, Icon }) => (
                <Button
                  key={key}
                  type="button"
                  variant="ghost"
                  className="px-1 aria-pressed:bg-fill-active"
                  aria-pressed={kind === key}
                  onClick={() => setKind(key)}
                >
                  <Icon className="hidden size-4 sm:block" />
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
          {kind === "weekly" && (
            <>
              <div
                className="grid grid-cols-4 gap-1 @min-[328px]:grid-cols-7"
                role="group"
                aria-label="Repeat on"
              >
                {days.map((label, i) => (
                  <Button
                    key={label}
                    type="button"
                    size="sm"
                    className="px-0"
                    aria-pressed={selected.includes(i + 1)}
                    variant={selected.includes(i + 1) ? "default" : "outline"}
                    onClick={() =>
                      setSelected(
                        selected.includes(i + 1)
                          ? selected.filter((day) => day !== i + 1)
                          : [...selected, i + 1].sort(),
                      )
                    }
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-ds-2 font-medium">
                  Run at
                  <Input
                    type="time"
                    className="w-auto"
                    name="time"
                    required
                    defaultValue={rule?.kind === "weekly" ? rule.time : "09:00"}
                  />
                </label>
                <span className="text-xs text-muted-foreground">{timezone}</span>
              </div>
              {!selected.length && <p role="status">Choose at least one day.</p>}
            </>
          )}
          {kind === "interval" && (
            <Field label="Repeat">
              <Select
                name="minutes"
                defaultValue={String(rule?.kind === "interval" ? rule.minutes : 60)}
              >
                {intervals.map((minutes) => (
                  <SelectOption key={minutes} value={String(minutes)}>
                    {intervalLabel(minutes)}
                  </SelectOption>
                ))}
              </Select>
            </Field>
          )}
          {kind === "webhook" && (
            <p className="text-muted-foreground">
              An authenticated POST runs your saved prompt up to once every 15 minutes. Request
              bodies are ignored.{" "}
              {rule?.kind !== "webhook" && "You’ll get a URL and a secret token when you save."}
            </p>
          )}
          {rule?.kind === "webhook" && kind !== "webhook" && (
            <p>Saving will revoke the current webhook token.</p>
          )}
        </div>
        <div className="min-w-0">
          <fieldset className={fieldStack}>
            <legend className={cn("mb-ds-2", fieldLabel)}>Callback webhook</legend>
            <p className={fieldHelp}>Send the bot’s reply and run status to an HTTPS endpoint.</p>
            <Field label="Callback URL">
              <Input
                name="callbackUrl"
                type="url"
                maxLength={2000}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://..."
              />
            </Field>
            <Field label="Callback secret">
              <Input
                name="callbackSecret"
                disabled={!url.trim()}
                type="password"
                autoComplete="new-password"
                maxLength={500}
                placeholder={keepsSecret ? "Leave blank to keep current secret" : "Optional"}
              />
            </Field>
            {initial?.hasCallbackSecret && changed && (
              <p role="status" className="text-xs text-fg-secondary">
                {url.trim()
                  ? "Changing the URL removes the saved secret. Enter a new secret if this endpoint requires one."
                  : "Removing the URL also removes the saved secret."}
              </p>
            )}
            {keepsSecret && (
              <label className="flex w-fit cursor-pointer items-center gap-ds-2 text-xs text-fg-secondary">
                <Checkbox name="clearCallbackSecret" />
                Clear saved secret
              </label>
            )}
          </fieldset>
        </div>
      </Rows>
      {!pane && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" disabled={busy} variant="outline" onClick={cancel}>
            Cancel
          </Button>
          {submitButton}
        </div>
      )}
    </form>
  );
  if (!pane)
    return (
      <>
        <h3 className="font-medium">{title}</h3>
        {form}
      </>
    );
  return (
    <BotSettingsSubView
      title={title}
      busy={busy}
      error={error}
      footer={submitButton}
      onBack={cancel}
    >
      {form}
    </BotSettingsSubView>
  );
}

export function BotAutomations({ team, room, active }: Chat) {
  const pane = useContext(BotSettingsInPane);
  const primary = useBotSettingsPrimary();
  const list = useApiResource(
    "team-automations:" + team + ":" + room,
    () => api.teamAutomations(team, room),
    { staleTime: 0, enabled: active },
  );
  const [edit, setEdit] = useState<TeamAutomation | "new" | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "delete" | "rotate"; id: string } | null>(null);
  const [secret, setSecret] = useState<{ id: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { resource } = list;
  useEffect(() => {
    if (!active || edit || busy || secret) return;
    const timer = setInterval(() => void resource.load(0), 15000);
    return () => clearInterval(timer);
  }, [active, resource, edit, busy, secret]);
  const change = async (command: TeamAutomationCommand) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.changeTeamAutomation(team, room, command);
      if (result.token) setSecret({ id: result.id, token: result.token });
      setEdit(null);
      setConfirm(null);
      resource.invalidate();
      await list.refresh();
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setBusy(false);
    }
  };
  const empty = list.data?.items.length === 0;
  const cost = "Runs use your credits and need $0.25 available. They can’t access your machine.";
  const create = list.data && (
    <Button
      size={list.data.items.length || pane ? "md" : "xl"}
      variant={primary}
      disabled={busy}
      onClick={() => {
        setEdit("new");
        setConfirm(null);
        setError("");
      }}
    >
      <Plus />
      New automation
    </Button>
  );
  const Secret = pane ? BotSettingsFields : SettingsCard;
  const secretRow = pane ? undefined : settingsInset;
  const leave = () => {
    setError("");
    setEdit(null);
  };
  const problem = !!(error || list.error) && (
    <p role="alert" className={cn("text-ui text-destructive", pane && "not-first:mt-ds-3")}>
      {error || describeAuthError(list.error)}
    </p>
  );
  const none = (
    <EmptyState
      raised
      icon={<CalendarClock />}
      title="No automations yet"
      description="Run a prompt on a schedule or from a webhook."
      // In a pane it is in the title row, as over a list.
      action={!pane && create}
    />
  );
  return (
    // In the chat's panel, a column the height of the tab: the list or the empty state fills it, and
    // the cost note sits at its foot. The empty state centres itself in what is left (EmptyState
    // fills a flex column when no content panel places it). In a pane it is a block, as the list is.
    <div className={cn(!pane && "flex min-h-full flex-col gap-4")}>
      {secret && (
        <PageSection
          title="Connect your webhook"
          description="Copy the token now. It’s shown only once. Anyone with it can trigger this prompt and spend your credits."
        >
          <Secret>
            <div className={secretRow}>
              <CopyField label="POST URL" value={(list.data?.webhookBase ?? "") + secret.id} />
            </div>
            <div className={secretRow}>
              <CopyField label="Authorization header" value={"Bearer " + secret.token} />
              <p className={cn("mt-ds-2", fieldHelp)}>
                Send a unique Idempotency-Key header per event to prevent duplicate runs on retries.
              </p>
            </div>
          </Secret>
          <div className="mt-ds-3 flex flex-wrap justify-end gap-2">
            <Button variant={primary} onClick={() => setSecret(null)}>
              Done
            </Button>
          </div>
        </PageSection>
      )}
      {edit && (
        <AutomationForm
          title={edit === "new" ? "New automation" : "Edit automation"}
          initial={edit === "new" ? null : edit}
          busy={busy}
          error={error}
          cancel={leave}
          save={(command) => void change(command)}
        />
      )}
      {(!edit || pane) && !secret && (
        <>
          {!list.data && !list.error && (
            <p role="status" className="text-ui">
              Loading automations…
            </p>
          )}
          {empty && !pane && none}
          {(!!list.data?.items.length || (empty && pane)) && (
            <PageSection title="Schedules and webhooks" action={create}>
              <SettingsCard>
                {empty && none}
                {list.data?.items.map((item) => {
                  const Icon = item.trigger.kind === "webhook" ? Webhook : Clock3;
                  const status =
                    item.lastError ??
                    (item.status === "reserved"
                      ? "Running"
                      : item.status === "done"
                        ? "Completed"
                        : item.status === "failed"
                          ? "Failed"
                          : "Last run");
                  return (
                    <div key={item.id} className={cn("grid min-w-0 gap-2 text-ui", settingsInset)}>
                      <div className="flex items-center gap-2">
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 font-medium break-words">{item.name}</span>
                        {!item.enabled && (
                          <span className="rounded-ds-sm bg-fill-control px-ds-2 py-0.5 text-xs">
                            Paused
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-2 break-words text-fg-secondary">{item.prompt}</p>
                      <div className="grid gap-ds-1 text-xs">
                        <span className="flex flex-wrap gap-x-ds-2">
                          {scheduleLabel(item.trigger).map((part) => (
                            <span key={part}>{part}</span>
                          ))}
                        </span>
                        {item.nextAt && (
                          <span className="flex flex-wrap gap-x-ds-2">
                            <span>Next run</span>
                            <span>{dateLabel(item.nextAt)}</span>
                          </span>
                        )}
                        {item.lastAt && (
                          <span
                            className={cn(
                              "flex flex-wrap gap-x-ds-2",
                              item.lastError || item.status === "failed"
                                ? "text-status-danger"
                                : "text-fg-secondary",
                            )}
                          >
                            <span>{status}</span>
                            <span>{dateLabel(item.lastAt)}</span>
                          </span>
                        )}
                        {item.callbackUrl && (
                          <div
                            className={
                              item.lastCallbackError && item.lastCallbackAt
                                ? "text-status-danger"
                                : "text-fg-secondary"
                            }
                          >
                            <span className="flex flex-wrap gap-x-ds-2">
                              <span>
                                {!item.lastCallbackAt
                                  ? "Callback configured"
                                  : item.lastCallbackError
                                    ? `Callback failed (${item.lastCallbackStatus ?? item.lastCallbackError})`
                                    : `Callback delivered (${item.lastCallbackStatus ?? "OK"})`}
                              </span>
                              {item.lastCallbackAt && <span>{dateLabel(item.lastCallbackAt)}</span>}
                            </span>
                            {item.lastCallbackAt &&
                              item.lastCallbackError &&
                              item.lastCallbackStatus != null && (
                                <p className="break-words">{item.lastCallbackError}</p>
                              )}
                          </div>
                        )}
                      </div>
                      {!!item.runs?.length && (
                        <Details className="group/runs min-w-0 text-xs">
                          <summary className="flex w-fit cursor-pointer list-none items-center gap-ds-1 rounded-ds-sm font-medium outline-none focus-visible:ring-1 focus-visible:ring-focus [&::-webkit-details-marker]:hidden">
                            <ChevronRight
                              aria-hidden="true"
                              className="size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded/runs:rotate-90 motion-reduce:transition-none"
                            />
                            Recent runs ({item.runs.length})
                          </summary>
                          <ol className="mt-ds-2 max-h-52 space-y-ds-3 overflow-auto pl-ds-5">
                            {item.runs.map((run) => (
                              <li key={run.id} className="grid gap-ds-1">
                                <div className="flex flex-wrap justify-between gap-ds-2">
                                  <span className={run.error ? "text-status-danger" : ""}>
                                    {run.status === "done"
                                      ? "Completed"
                                      : run.status === "failed"
                                        ? "Failed"
                                        : "Running"}
                                  </span>
                                  <time
                                    dateTime={run.at}
                                    className="text-fg-secondary"
                                    title={new Date(run.at).toLocaleString()}
                                  >
                                    {dateLabel(run.at)}
                                  </time>
                                </div>
                                {run.error && (
                                  <p className="wrap-anywhere text-status-danger">{run.error}</p>
                                )}
                                {run.callbackError ? (
                                  <p className="wrap-anywhere text-status-danger">
                                    {run.callbackError}
                                  </p>
                                ) : (
                                  run.callbackStatus != null && (
                                    <p className="text-fg-secondary">
                                      Callback delivered (HTTP {run.callbackStatus})
                                    </p>
                                  )
                                )}
                                {run.status === "running" &&
                                  Date.now() - Date.parse(run.at) > 15 * 60_000 && (
                                    <span>Completion unconfirmed. Check the bot chat.</span>
                                  )}
                              </li>
                            ))}
                          </ol>
                        </Details>
                      )}
                      {item.trigger.kind === "webhook" && (
                        <CopyField label="POST URL" value={list.data?.webhookBase + item.id} />
                      )}
                      {confirm?.id === item.id ? (
                        <div className="grid gap-2 border-t pt-3">
                          <p>
                            {confirm.kind === "delete"
                              ? "Delete this automation? Past messages and charges will stay in your history."
                              : "Replace the token? The current token will stop working immediately."}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              disabled={busy}
                              onClick={() => setConfirm(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busy}
                              onClick={() => void change(confirm)}
                            >
                              {confirm.kind === "delete" ? "Delete automation" : "Replace token"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1 border-t pt-2">
                          <Button
                            variant="ghost"
                            size="md"
                            disabled={busy}
                            onClick={() =>
                              void change({ kind: "enable", id: item.id, enabled: !item.enabled })
                            }
                          >
                            {item.enabled ? <Pause /> : <Play />}
                            {item.enabled ? "Pause" : "Resume"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="md"
                            disabled={busy}
                            onClick={() => {
                              setEdit(item);
                              setConfirm(null);
                              setError("");
                            }}
                          >
                            Edit
                          </Button>
                          {item.trigger.kind === "webhook" && (
                            <Button
                              variant="ghost"
                              size="md"
                              disabled={busy}
                              onClick={() => setConfirm({ kind: "rotate", id: item.id })}
                            >
                              Replace token
                            </Button>
                          )}
                          <Button
                            className="ml-auto"
                            variant="ghost"
                            size="icon-sm"
                            disabled={busy}
                            aria-label={"Delete " + item.name}
                            onClick={() => setConfirm({ kind: "delete", id: item.id })}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </SettingsCard>
            </PageSection>
          )}
        </>
      )}
      {!(edit && pane) && problem}
      {/* The cost note is pinned to the foot of the panel's tab, under the list or the empty state. */}
      {!secret &&
        (pane ? (
          <BotSettingsNote>{cost}</BotSettingsNote>
        ) : (
          <p className="mt-auto text-center text-xs leading-relaxed text-balance text-fg-secondary">
            {cost}
          </p>
        ))}
    </div>
  );
}

import { EmptyState } from "@/components/ui/empty-state";
import { useContext, useState } from "react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { BINDINGS, isCompactCommand, type CommandId } from "@/shortcuts/bindings";
import { cn } from "cn";
import { settingsInset } from "@/views/settings-classes";
import { Row, Section, SettingsCard } from "@/views/settings-primitives";
import { SettingsChoice } from "./settings-choice";
import {
  FOLLOW_UP_MODES,
  setFollowUpMode,
  useFollowUpMode,
  FollowUpPreferencesContext,
  type FollowUpMode,
} from "@/agents/follow-ups";
import { MOD_KEY } from "@/lib/platform";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShortcutEditor } from "@/shortcuts/editor";
import { useShortcutPreferences } from "@/shortcuts/preferences-context";
import { ShortcutKeys } from "@/shortcuts/shortcut-keys";
import { bindingLabel, mainBinding, usableBindings } from "@/shortcuts/keymap";
import { isTauri } from "@/tauri";

const GROUPS: readonly {
  title: string;
  description?: string;
  commands: readonly CommandId[];
}[] = [
  {
    title: "Project",
    commands: ["search", "find-file", "new-project", "settings", "shortcuts"],
  },
  {
    title: "Agent chat",
    description: "Escape stops the running agent.",
    commands: ["start-dictation"],
  },
  {
    title: "Tabs",
    description: "Switch between tabs and organize your project.",
    commands: [
      "new-tab",
      "resume-chat",
      "previous-tab",
      "next-tab",
      "close-tab",
      "rename-tab",
      "move-tab-left",
      "move-tab-right",
    ],
  },
  {
    title: "Panes",
    description: "Arrow keys on a split divider resize panes.",
    commands: [
      "new-pane",
      "split-left",
      "split-horizontal",
      "split-up",
      "split-vertical",
      "focus-left",
      "focus-right",
      "focus-up",
      "focus-down",
      "close-pane",
    ],
  },
];

const CONTEXT_LABEL: Partial<Record<string, string>> = {
  tab: "focused tab",
  "outside-terminal": "outside terminals",
};

const FOLLOW_UP_LABEL: Record<FollowUpMode, string> = {
  steer: "Steer the current turn",
  queue: "Queue for after the turn",
};

/** What Enter does with a message written while an agent works. */
function FollowUpSettings() {
  const mode = useFollowUpMode();
  const compact = useContext(CompactLayoutContext);
  const external = useContext(FollowUpPreferencesContext);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Section
      title="Follow-ups"
      description="Slash commands, and agents that cannot be steered, always queue."
    >
      <SettingsCard>
        <Row
          label={compact ? "Sending while an agent works" : "Enter while an agent works"}
          // On a phone, ⌘/Ctrl+Enter is how an external keyboard sends at all.
          {...(compact
            ? {}
            : {
                hint: (
                  <>
                    <ShortcutKeys text={`${MOD_KEY}+Enter`} plain /> does the other.
                  </>
                ),
              })}
        >
          <SettingsChoice
            label="Follow-ups"
            value={mode}
            disabled={saving}
            options={FOLLOW_UP_MODES.map((value) => ({ value, label: FOLLOW_UP_LABEL[value] }))}
            onChange={(next) => {
              if (!external) return setFollowUpMode(next);
              setSaving(true);
              setError(null);
              void external
                .save(next)
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error ? cause.message : "Could not save follow-up preference.",
                  ),
                )
                .finally(() => setSaving(false));
            }}
          />
        </Row>
      </SettingsCard>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </Section>
  );
}

/** A row's shortcuts: the main one as chips, then on the same line in muted text any condition on
 * it, and any others with theirs. */
function ShortcutList({ id }: { id: CommandId }) {
  const { keymap, mac } = useShortcutPreferences();
  const main = mainBinding(keymap[id], isTauri());
  if (!main) return <span className="text-muted-foreground">Unassigned</span>;
  const others = usableBindings(keymap[id], isTauri()).filter((binding) => binding !== main);
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5 text-right">
      <ShortcutKeys strokes={main.keys} mac={mac} size="md" />
      {main.context && CONTEXT_LABEL[main.context] && (
        <span className="text-xs whitespace-nowrap text-muted-foreground">
          {CONTEXT_LABEL[main.context]}
        </span>
      )}
      {others.map((binding, index) => (
        <span
          key={index}
          className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground"
        >
          also <ShortcutKeys strokes={binding.keys} mac={mac} plain />
          {binding.context &&
            CONTEXT_LABEL[binding.context] &&
            ` ${CONTEXT_LABEL[binding.context]}`}
        </span>
      ))}
    </span>
  );
}

export function ShortcutSettings() {
  const compact = useContext(CompactLayoutContext);
  const preferences = useShortcutPreferences();
  const [editing, setEditing] = useState<CommandId | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = (id: CommandId) => {
    const label = BINDINGS.find((binding) => binding.id === id)?.label ?? id;
    return `${label} ${usableBindings(preferences.keymap[id], isTauri())
      .map((binding) => bindingLabel(binding, preferences.mac))
      .join(" ")}`
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  };
  return (
    <>
      {compact && <FollowUpSettings />}
      <Section title="Keyboard shortcuts">
        <SettingsCard>
          <div className={settingsInset}>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                className="min-w-0 flex-1 basis-56"
                aria-label="Filter shortcuts"
                // The desktop wording is cut off at a phone's width.
                placeholder={compact ? "Search shortcuts" : "Find a command or shortcut…"}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <Button
                variant="outline"
                className={
                  compact && !Object.keys(preferences.overrides).length ? "hidden" : undefined
                }
                disabled={busy || !Object.keys(preferences.overrides).length}
                onClick={() => {
                  setBusy(true);
                  setError(null);
                  void preferences
                    .save({})
                    .catch((cause: unknown) =>
                      setError(
                        cause instanceof Error ? cause.message : "Could not restore shortcuts.",
                      ),
                    )
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Restoring…" : "Restore all defaults"}
              </Button>
            </div>
            {!compact && (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                Escape cancels a sequence. Closing a pane or tab leaves its sessions running.
              </p>
            )}
            {error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </SettingsCard>
      </Section>
      {!compact && <FollowUpSettings />}
      {!BINDINGS.some(
        (binding) => matches(binding.id) && (!compact || isCompactCommand(binding.id)),
      ) && <EmptyState compact role="status" inset="flush" title="No matching shortcuts" />}
      {GROUPS.filter((group) =>
        group.commands.some((id) => matches(id) && (!compact || isCompactCommand(id))),
      ).map((group) => (
        <Section key={group.title} title={group.title} description={group.description}>
          <SettingsCard>
            <dl className="divide-y">
              {BINDINGS.filter(
                (binding) =>
                  group.commands.includes(binding.id) &&
                  matches(binding.id) &&
                  (!compact || isCompactCommand(binding.id)),
              ).map((binding) => (
                <div
                  key={binding.id}
                  className={cn(
                    settingsInset,
                    "flex flex-col items-start justify-between gap-2 md:flex-row md:items-center md:gap-6",
                  )}
                >
                  <dt className="text-ui font-medium">{binding.label}</dt>
                  <dd className="flex max-w-full flex-wrap items-center justify-end gap-2">
                    <ShortcutList id={binding.id} />
                    <Button
                      variant="outline"
                      aria-label={`Edit ${binding.label} shortcuts`}
                      onClick={() => setEditing(binding.id)}
                    >
                      Edit
                    </Button>
                  </dd>
                </div>
              ))}
            </dl>
          </SettingsCard>
        </Section>
      ))}
      {editing && <ShortcutEditor key={editing} id={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

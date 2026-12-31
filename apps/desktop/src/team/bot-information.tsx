import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form-field";
import { InlineErrorForm } from "@/components/ui/inline-errors";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { BotSettingsFields, BotSettingsNote } from "./bot-settings-panel";
import { BotInstructionsField, BotNameField, BotRoleField, RENAMING, type Profile } from "./forms";

/** Editing a bot in place: whether it is, and what its form does. */
export interface BotEditing {
  on: boolean;
  set: (on: boolean) => void;
  /** Something of the bot is being saved or removed. */
  busy: boolean;
  saving: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

const PROFILE = ["name", "role", "instructions"] as const;

/**
 * What a bot is, in Manage bots: a block with its name, role and responsibilities, and one under it
 * with what it runs on. Whoever may edit it has Edit, which turns the first one's fields into
 * inputs in place and leaves the second as it is.
 */
export function BotInformation({
  bot,
  personal = false,
  owner,
  runsOn,
  note,
  edit,
}: {
  bot: Profile;
  personal?: boolean;
  /** Whose it is, for someone else's bot. */
  owner?: string | undefined;
  /** The rows of the second block: its model, or where it runs. */
  runsOn: ReactNode;
  /** What using it costs, under the blocks. */
  note: ReactNode;
  edit?: BotEditing | undefined;
}) {
  const id = useId();
  const editing = !!edit?.on;
  const [changed, setChanged] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const was = useRef(editing);
  useEffect(() => {
    if (was.current === editing) return;
    was.current = editing;
    // The button that was pressed is gone: on to the first field, and back to Edit after.
    const name = form.current?.elements.namedItem("name");
    const next = editing ? name : editButton.current;
    if (next instanceof HTMLElement) next.focus({ preventScroll: true });
  }, [editing]);
  return (
    <div>
      <PageSection
        title="Profile"
        action={
          edit &&
          (editing ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={edit.busy}
                onClick={() => edit.set(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form={id}
                disabled={!changed || edit.busy}
                // The disabled fill is the pane's own colour in light.
                className="disabled:bg-fill-control"
              >
                {edit.saving ? "Saving…" : "Save"}
              </Button>
            </>
          ) : (
            <Button
              ref={editButton}
              type="button"
              variant="outline"
              onClick={() => {
                setChanged(false);
                edit.set(true);
              }}
            >
              Edit
            </Button>
          ))
        }
      >
        {edit && editing ? (
          <InlineErrorForm
            ref={form}
            id={id}
            onSubmit={edit.onSubmit}
            onInput={(event) => {
              const { elements } = event.currentTarget;
              setChanged(
                PROFILE.some((key) => {
                  const field = elements.namedItem(key);
                  return !!field && "value" in field && field.value !== bot[key];
                }),
              );
            }}
          >
            {/* Beside the buttons, which are in view whenever one of them is pressed. */}
            {edit.error && (
              <p role="alert" className="mb-ds-3 text-status-danger">
                {edit.error}
              </p>
            )}
            <BotSettingsFields>
              <BotNameField bot={bot} help={personal ? undefined : RENAMING} />
              <BotRoleField bot={bot} />
              <BotInstructionsField bot={bot} personal={personal} />
            </BotSettingsFields>
          </InlineErrorForm>
        ) : (
          <BotSettingsFields>
            <Field group label="Bot name">
              <Value>@{bot.name}</Value>
            </Field>
            {bot.role && (
              <Field group label="Role">
                <Value>{bot.role}</Value>
              </Field>
            )}
            {bot.instructions && (
              <Field group label="Responsibilities">
                <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap text-fg-primary">
                  {bot.instructions}
                </p>
              </Field>
            )}
            {owner && (
              <Field group label="Owner">
                <Value>{owner}</Value>
              </Field>
            )}
          </BotSettingsFields>
        )}
      </PageSection>
      <SettingsCard className="mt-ds-section">{runsOn}</SettingsCard>
      <BotSettingsNote>{note}</BotSettingsNote>
    </div>
  );
}

function Value({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-ds-2 wrap-anywhere text-fg-primary">
      {children}
    </div>
  );
}

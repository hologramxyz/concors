import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { openExternal } from "@/tauri";
import { useTeam } from "./state";
import { BotMark } from "./sidebar";
import type { TeamCommand, TeamView } from "@concors/api-client";

export function Submit({
  label,
  run,
  children,
  disabled = false,
}: {
  label: string;
  run: (form: FormData) => Promise<void>;
  children?: ReactNode;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      await run(new FormData(form));
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="grid max-w-xl gap-3 rounded-lg border bg-card p-4"
    >
      {children}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="justify-self-start" disabled={busy || disabled}>
        {busy ? "Working…" : label}
      </Button>
    </form>
  );
}
const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
const values = (f: FormData, key: string) => f.getAll(key).map(String);
function People({
  items,
  selected = [],
}: {
  items: { id: string; name: string }[];
  selected?: string[];
}) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-xs text-muted-foreground">People</legend>
      {items.map((p) => (
        <label key={p.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            name="people"
            value={p.id}
            defaultChecked={selected.includes(p.id)}
          />
          {p.name}
        </label>
      ))}
    </fieldset>
  );
}
function Bots({ items }: { items: TeamView["bots"] }) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-xs text-muted-foreground">Bots</legend>
      {items
        .filter((b) => b.canDm)
        .map((b) => (
          <label className="flex items-center gap-2" key={b.id}>
            <input type="checkbox" name="bots" value={b.id} />
            <BotMark name={b.name} />@{b.name}
          </label>
        ))}
    </fieldset>
  );
}
const selectClass = "rounded-md border bg-background px-2 py-1.5 text-sm";
export function ConversationForm({
  mode,
  roomId,
}: {
  mode: "dm" | "channel" | "bot" | "add";
  roomId?: string;
}) {
  const { user, team, data, home, go } = useTeam();
  if (!team || !data.data || !home.data) return null;
  const { members, bots } = data.data;
  const peers = members.filter((m) => m.id !== user);
  const models = home.data.models;
  const run = async (f: FormData) => {
    let op: TeamCommand;
    const people = values(f, "people"),
      botIds = values(f, "bots");
    if (mode === "bot")
      op = {
        kind: "bot",
        model: value(f, "model"),
        name: value(f, "name"),
        instructions: value(f, "instructions"),
        people,
      };
    else if (mode === "dm") {
      const recipient = value(f, "recipient"),
        separator = recipient.indexOf(":");
      const kind = recipient.slice(0, separator),
        id = recipient.slice(separator + 1);
      if (!id) throw new Error("Choose a recipient");
      op = {
        kind: "room",
        type: "dm",
        name: "Direct message",
        people: kind === "human" ? [id] : [],
        bots: kind === "bot" ? [id] : [],
      };
    } else if (mode === "add" && roomId) op = { kind: "add", roomId, people, bots: botIds };
    else op = { kind: "room", type: "channel", name: value(f, "name"), people, bots: botIds };
    let result = await api.teamCommand(team.id, op);
    if (mode === "bot")
      result = await api.teamCommand(team.id, {
        kind: "room",
        type: "dm",
        name: value(f, "name"),
        people: [],
        bots: [result.id],
      });
    await data.refresh();
    go("room", result.id);
  };
  const label = {
    bot: "Create bot",
    channel: "Create channel",
    dm: "Open direct message",
    add: "Add participants",
  }[mode];
  return (
    <Submit label={label} run={run} disabled={mode === "bot" && !models.length}>
      {mode === "dm" ? (
        <label className="grid gap-2">
          Recipient
          <select name="recipient" className={selectClass} required defaultValue="">
            <option disabled value="">
              Choose a person or bot
            </option>
            {peers.map((p) => (
              <option key={p.id} value={"human:" + p.id}>
                {p.name}
              </option>
            ))}
            {bots
              .filter((b) => b.canDm)
              .map((b) => (
                <option key={b.id} value={"bot:" + b.id}>
                  @{b.name}
                </option>
              ))}
          </select>
        </label>
      ) : (
        mode !== "add" && (
          <label className="grid gap-1">
            {mode === "bot" ? "Bot name" : "Channel name"}
            <Input
              required
              name="name"
              maxLength={mode === "bot" ? 31 : 80}
              pattern={mode === "bot" ? "[a-zA-Z][a-zA-Z0-9_\\-]*" : undefined}
              placeholder={mode === "bot" ? "chief" : "release"}
            />
          </label>
        )
      )}
      {mode === "bot" && (
        <>
          <label className="grid gap-1">
            Model
            <select name="model" required className={selectClass}>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          {!models.length && <p role="status">Managed inference has not been configured.</p>}
          <label className="grid gap-1">
            Job
            <Textarea
              required
              name="instructions"
              maxLength={1800}
              placeholder="Triage release work and keep the board current."
            />
          </label>
        </>
      )}
      {mode !== "dm" && <People items={peers} />}
      {(mode === "channel" || mode === "add") && <Bots items={bots} />}
    </Submit>
  );
}
export function TeamSettings({ allowCheckout = true }: { allowCheckout?: boolean }) {
  const { user, home, data, team, switchTeam, go } = useTeam();
  const info = home.data;
  const [notice, setNotice] = useState("");
  if (!info) return <p>Loading teams…</p>;
  return (
    <div className="space-y-5">
      {info.teams.length > 0 && (
        <label className="grid max-w-xl gap-1">
          Team
          <select
            className={selectClass}
            value={team?.id ?? ""}
            onChange={(e) => switchTeam(e.target.value)}
          >
            {info.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {info.invitations.map((i) => (
        <Submit
          key={i.id}
          label={"Join " + i.name}
          run={async () => {
            const r = await api.joinTeam(i.id);
            await home.refresh();
            switchTeam(r.id);
          }}
        />
      ))}
      <Submit
        label="Create team"
        run={async (f) => {
          const r = await api.createTeam(value(f, "name"));
          await home.refresh();
          switchTeam(r.id);
        }}
      >
        <label className="grid gap-1">
          New team name
          <Input required name="name" maxLength={80} />
        </label>
      </Submit>
      {team?.owner === user && team && (
        <Submit
          label="Invite teammate"
          run={async (f) => {
            await api.teamCommand(team.id, { kind: "invite", email: value(f, "email") });
            setNotice("Invitation is ready for " + value(f, "email"));
          }}
        >
          <label className="grid gap-1">
            Teammate’s sign-in email
            <Input name="email" type="email" required />
          </label>
          <p className="text-xs text-muted-foreground">They can accept under Teams in Concors.</p>
        </Submit>
      )}
      {notice && <p role="status">{notice}</p>}
      {team && (
        <section className="space-y-2">
          <div className="flex items-center gap-3">
            <h3 className="font-medium">Managed bots</h3>
            <Button size="sm" variant="outline" onClick={() => go("bot")}>
              New bot
            </Button>
          </div>
          {data.data?.bots.map((b) => (
            <details key={b.id} className="rounded-md border p-2">
              <summary className="cursor-pointer">
                @{b.name} · {b.model}
              </summary>
              {b.owner === user && info.models.length > 0 && (
                <Submit
                  label="Save model"
                  run={async (f) => {
                    await api.teamCommand(team.id, {
                      kind: "configure_bot",
                      botId: b.id,
                      model: value(f, "model"),
                    });
                    await data.refresh();
                  }}
                >
                  <label className="grid gap-1">
                    Model
                    <select name="model" defaultValue={b.model} className={selectClass}>
                      {info.models.map((model) => (
                        <option key={model}>{model}</option>
                      ))}
                    </select>
                  </label>
                </Submit>
              )}
              {b.owner === user && (
                <Submit
                  label="Save DM access"
                  run={async (f) => {
                    await api.teamCommand(team.id, {
                      kind: "share",
                      botId: b.id,
                      people: values(f, "people"),
                    });
                    await data.refresh();
                  }}
                >
                  <People
                    items={(data.data?.members ?? []).filter((m) => m.id !== user)}
                    selected={b.sharedWith}
                  />
                </Submit>
              )}
            </details>
          ))}
        </section>
      )}
      <section className="grid gap-2">
        <h3 className="font-medium">Your bot credits · ${(info.micros / 1e6).toFixed(4)}</h3>
        <p className="text-sm text-muted-foreground">
          Managed model usage plus 10%. Coding sessions use the account connected on your machine.
        </p>
        {allowCheckout && (
          <Submit
            label="Add $10 in credits"
            disabled={!info.checkoutAvailable}
            run={async () => {
              const r = await api.buyTeamCredits();
              await openExternal(r.url);
            }}
          />
        )}
        {info.ledger.slice(0, 5).map((row, i) => (
          <div key={i} className="text-xs text-muted-foreground">
            {row.model} · {row.status} · ${((row.charged ?? 0) / 1e6).toFixed(6)}
          </div>
        ))}
      </section>
    </div>
  );
}

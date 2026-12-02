import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Bug, GitPullRequest, Network, Search, Shuffle } from "lucide-react";
import {
  BOT_LOOK_COLORS,
  BOT_LOOK_FACES,
  BOT_LOOK_TEXTURES,
  type BotLook,
  type BotTemplate,
  type ProviderStatus,
} from "@concors/protocol";
import { cn } from "cn";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScheduleSelect } from "@/schedules/schedule-select";
import { ProviderIcon } from "@/agents/provider-icon";
import { BotCharacter } from "./bot-character";
import { bodyUrl } from "./character-bodies";
import { botLook, shuffleLook } from "./character";
import { useBots } from "./use-bots";
import { NewBotContext } from "./new-bot-context";

/** Ready-made jobs: each fills in what the bot should own and a name, which stay editable. */
const BOT_TEMPLATE_CHOICES: readonly {
  id: BotTemplate;
  label: string;
  icon?: typeof Network;
  own: string;
  name: string;
}[] = [
  {
    id: "chief-of-staff",
    label: "Chief of Staff",
    icon: Network,
    own: "Each weekday morning, read every workspace and tell me what needs me.",
    name: "Chief of Staff",
  },
  {
    id: "qa-engineer",
    label: "QA Engineer",
    icon: Bug,
    own: "When a pull request opens, run the tests and post what fails.",
    name: "QA Engineer",
  },
  {
    id: "seo-writer",
    label: "SEO writer",
    icon: Search,
    own: "Grow search traffic for our site. Find our weakest page every week and fix it.",
    name: "Search Guy",
  },
  {
    id: "release-captain",
    label: "Release captain",
    icon: GitPullRequest,
    own: "Ship a release every Friday: write the notes, tag it, and post it.",
    name: "Release Captain",
  },
  { id: "blank", label: "Blank", own: "", name: "" },
];

/** Holds the New bot dialog for the whole shell; a made bot's chat opens through `onOpen`. */
export function NewBotProvider({
  onOpen,
  children,
}: {
  onOpen: (sessionId: string) => void;
  children: ReactNode;
}) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const open = useCallback((id: string) => setProjectId(id), []);
  return (
    <NewBotContext value={open}>
      {children}
      {projectId && (
        <NewBotDialog
          projectId={projectId}
          onClose={() => setProjectId(null)}
          onCreated={(sessionId) => {
            setProjectId(null);
            if (sessionId) onOpen(sessionId);
          }}
        />
      )}
    </NewBotContext>
  );
}

/**
 * One short step, as Grok's and Devin's bots start: say what it should own (or start from a
 * template), name it, pick where it lives and what runs it. Everything else, what it may touch,
 * when it runs and when it asks, the bot sets up by talking, in its chat.
 */
export function NewBotDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose: () => void;
  onCreated: (sessionId: string | null) => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const bots = useBots();
  const workspaces = (connection?.workspace?.projects ?? []).filter((p) => p.directory);
  const [own, setOwn] = useState("");
  const [template, setTemplate] = useState<BotTemplate | null>(null);
  const [name, setName] = useState("");
  const [home, setHome] = useState(projectId);
  // A character in a colour no other bot wears yet; Shuffle and the pickers change it.
  const taken = bots.map((bot) => botLook(bot).color);
  const [look, setLook] = useState<BotLook>(() => shuffleLook(taken));
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [provider, setProvider] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ownField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    let current = true;
    if (!connection) return;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then((result) => {
        if (!current) return;
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        const installed = result.outcome.providers.filter(
          (p) => p.enabled && p.installed && !p.subscription,
        );
        setProviders(installed);
        setProvider((value) => value || installed[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not load harnesses");
      });
    return () => {
      current = false;
    };
  }, [connection]);
  const pick = (id: BotTemplate) => {
    const chosen = BOT_TEMPLATE_CHOICES.find((item) => item.id === id);
    const previous = BOT_TEMPLATE_CHOICES.find((item) => item.id === template);
    setTemplate(id);
    if (!chosen) return;
    // A template fills in what is still its own, never what the person typed.
    if (!own.trim() || own === previous?.own) setOwn(chosen.own);
    if (!name.trim() || name === previous?.name) setName(chosen.name);
    ownField.current?.focus();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!connection) return;
    if (!name.trim()) {
      setError("Give it a name first.");
      return;
    }
    if (!provider) {
      setError("Install a harness in Settings first.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await connection.requestBot(
        {
          kind: "create",
          name: name.trim(),
          job: own.trim(),
          ...(template ? { template } : {}),
          projectId: home,
          provider,
          model: null,
          look,
        },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      onCreated(result.outcome.bot?.sessionId ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not make the bot");
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        size="wide"
        className={cn("overflow-hidden", compact && "mobile-select-sheet")}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          ownField.current?.focus({ preventScroll: true });
        }}
      >
        <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>New bot</DialogTitle>
          </DialogHeader>
          <fieldset disabled={pending} className="min-h-0 space-y-4 overflow-y-auto p-1 text-ui">
            <label className="block space-y-1.5">
              <span>What should it own?</span>
              <Textarea
                ref={ownField}
                rows={3}
                maxLength={4000}
                value={own}
                onChange={(event) => setOwn(event.target.value)}
                placeholder="Say the job in plain words, like you would to a new teammate"
              />
            </label>
            <div className="space-y-1.5">
              <span id="new-bot-templates">Or start from</span>
              <div
                role="radiogroup"
                aria-labelledby="new-bot-templates"
                className="flex flex-wrap gap-1.5"
              >
                {BOT_TEMPLATE_CHOICES.map(({ id, label, icon: Icon }) => (
                  <Button
                    key={id}
                    type="button"
                    size="sm"
                    role="radio"
                    aria-checked={template === id}
                    variant={template === id ? "default" : "outline"}
                    onClick={() => pick(id)}
                  >
                    {Icon && <Icon aria-hidden="true" />}
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <LookPicker
              look={look}
              name={name.trim()}
              onChange={setLook}
              onShuffle={() => setLook(shuffleLook([...taken, look.color]))}
            />
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem_11rem]">
              <label className="block min-w-0 space-y-1.5">
                <span>Name</span>
                <Input
                  required
                  maxLength={60}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Give it a name"
                />
              </label>
              <ScheduleSelect
                label="Lives in"
                value={home}
                placeholder="Choose a workspace"
                options={workspaces.map((p) => ({ value: p.id, label: p.name }))}
                onChange={setHome}
              />
              <ScheduleSelect
                label="Runs with"
                value={provider}
                placeholder="Choose a harness"
                options={providers.map((p) => ({
                  value: p.id,
                  textValue: p.label,
                  label: (
                    <>
                      <ProviderIcon provider={p.id} />
                      {p.label}
                    </>
                  ),
                }))}
                onChange={setProvider}
              />
            </div>
            <p className="text-muted-foreground">
              You set the rest by talking to it: what it can touch, when it runs, when to ask you.
            </p>
          </fieldset>
          {error && (
            <p role="alert" className="text-ui text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Making it…" : "Create bot"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COLOR_NAMES: Record<BotLook["color"], string> = {
  yellow: "Yellow",
  gray: "Gray",
  olive: "Olive",
  clay: "Clay",
  blue: "Blue",
  sky: "Sky",
  pink: "Pink",
  lime: "Lime",
  orange: "Orange",
};
const FACE_NAMES: Record<BotLook["face"], string> = {
  pupils: "Round eyes",
  bars: "Bars",
  plate: "Visor",
  lids: "Sleepy",
  dots: "Dots",
};
const TEXTURE_NAMES: Record<BotLook["texture"], string> = {
  soft: "Soft",
  smooth: "Smooth",
  fuzzy: "Fuzzy",
};

/** The bot's character: colour, face and texture, each a row of choices, and Shuffle. */
function LookPicker({
  look,
  name,
  onChange,
  onShuffle,
}: {
  look: BotLook;
  name: string;
  onChange: (look: BotLook) => void;
  onShuffle: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <span id="new-bot-look">Look</span>
      <div
        role="group"
        aria-labelledby="new-bot-look"
        className="flex flex-wrap items-center gap-4 rounded-lg border p-3"
      >
        <span className="flex w-[84px] shrink-0 justify-center">
          <BotCharacter
            look={look}
            width={84}
            live
            label={name ? `${name}'s picture` : "Bot picture"}
          />
        </span>
        <div className="min-w-0 flex-1 basis-72 space-y-2">
          <Choices
            label="Colour"
            options={BOT_LOOK_COLORS}
            value={look.color}
            name={(color) => COLOR_NAMES[color]}
            onChange={(color) => onChange({ ...look, color })}
            render={(color) => (
              <img
                alt=""
                draggable={false}
                src={bodyUrl({ ...look, color })}
                className="h-[17px] w-[22px] object-contain"
              />
            )}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Choices
              label="Face"
              options={BOT_LOOK_FACES}
              value={look.face}
              name={(face) => FACE_NAMES[face]}
              onChange={(face) => onChange({ ...look, face })}
              render={(face) => <BotCharacter look={{ ...look, face }} width={28} />}
            />
            <Choices
              label="Texture"
              options={BOT_LOOK_TEXTURES}
              value={look.texture}
              name={(texture) => TEXTURE_NAMES[texture]}
              onChange={(texture) => onChange({ ...look, texture })}
            />
            <Button type="button" variant="ghost" size="sm" onClick={onShuffle}>
              <Shuffle aria-hidden="true" />
              Shuffle
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** One row of choices, drawn as the bot pane's Chat, Job, Memory and Runs switch. */
function Choices<T extends string>({
  label,
  options,
  value,
  name,
  onChange,
  render,
}: {
  label: string;
  options: readonly T[];
  value: T;
  name: (option: T) => string;
  onChange: (option: T) => void;
  /** A picture in place of the name, which then labels it for screen readers. */
  render?: (option: T) => ReactNode;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex flex-wrap rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          aria-label={render ? name(option) : undefined}
          title={render ? name(option) : undefined}
          onClick={() => onChange(option)}
          className={cn(
            "mobile-hit-area flex h-7 items-center justify-center rounded-md text-ui",
            render ? "px-1.5" : "px-2.5",
            value === option
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {render ? render(option) : name(option)}
        </button>
      ))}
    </div>
  );
}

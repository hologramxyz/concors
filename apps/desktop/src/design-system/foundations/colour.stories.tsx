import { DEFAULT_APPEARANCE } from "@concors/supervisor-character";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { contrastReport, type ContrastResult } from "../contrast";
import { formatOklch } from "../oklch";
import { primitive, resolveSemantic, semantic, type SemanticToken } from "../tokens";
import { contrastRatio, perceivedContrast } from "@/theme/color-math";
import { CountMark } from "@/components/ui/count-mark";
import { StatusMark } from "@/components/ui/status-mark";
import { attentionMarkOnLight, attentionPill, attentionVars } from "@/team/attention-colour";
import { BOT_PALETTES } from "@/team/bot-palette";
import { useSupervisorAttention } from "@/team/supervisor-attention";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = {
  title: "Foundations/Colour",
  parameters: { layout: "fullscreen" },
  play: ({ canvasElement }) => scrollsToEnd(canvasElement),
};
export default meta;
type Story = StoryObj;

function Swatch({ color, name }: { color: string; name: string }) {
  return (
    <div className="flex items-center gap-ds-2 text-xs">
      <span
        aria-hidden="true"
        className="size-8 shrink-0 rounded-ds-sm"
        style={{ background: color, boxShadow: "inset 0 0 0 1px var(--ds-border-subtle)" }}
      />
      <span className="flex flex-col">
        <span className="font-medium">{name}</span>
        <span className="font-mono text-fg-secondary">{color}</span>
        <span className="font-mono text-fg-secondary">{formatOklch(color)}</span>
      </span>
    </div>
  );
}

const STATUSES = ["success", "warning", "danger", "info"] as const;
const { color } = primitive;

/** The raw palette by role, each colour with its hex and OKLCH values. */
const GROUPS: [string, string, [string, string][]][] = [
  [
    "Brand",
    "Kept as they are: ink, paper, the board's neutral and the lilac of text selection.",
    [
      ["ink", color.ink],
      ["paper", color.paper],
      ["neutral", color.neutral],
      ["lilac.500", color.lilac[500]],
      ["white", color.white],
      ["black", color.black],
    ],
  ],
  [
    "Attention",
    "Attention uses one colour: the Supervisor bot's colour, yellow by default. The yellow, and the same with as much ink as small marks on light take to reach 3:1.",
    [
      ["yellow.500", color.yellow[500]],
      ["yellow.mark", color.yellow.mark],
    ],
  ],
  [
    "Status text",
    "For words: one OKLCH lightness per theme (48.5% light, 70% dark), each hue at 85% of the most chroma it allows there, so all look equally vivid. 4.5:1 on every surface and on its tint.",
    STATUSES.flatMap((s): [string, string][] => [
      [`${s}.light`, color[s].light],
      [`${s}.dark`, color[s].dark],
    ]),
  ],
  [
    "Status marks",
    "For dots, squares, status icons, progress, check marks and the done tick: 3:1 is enough, so each hue takes all the chroma the gamut gives, at one lightness per theme (57.8% light, the most 3:1 on the light canvas allows; 76% dark). The tints behind status text are the mark at 10% (light) or 14% (dark) over the surface.",
    STATUSES.flatMap((s): [string, string][] => [
      [`mark.${s}.light`, color.mark[s].light],
      [`mark.${s}.dark`, color.mark[s].dark],
    ]),
  ],
  [
    "Greys, light",
    "Mixed from ink and paper.",
    Object.entries(color.light).map(([step, hex]): [string, string] => [`light.${step}`, hex]),
  ],
  [
    "Greys, dark",
    "Red = green = blue for every one.",
    Object.entries(color.dark).map(([step, hex]): [string, string] => [`dark.${step}`, hex]),
  ],
];

export const Primitives: Story = {
  render: () => (
    <Page
      title="Colour: primitives"
      lead="The raw palette, by role. Nothing uses these directly except the semantic tokens."
    >
      {GROUPS.map(([title, note, swatches]) => (
        <Section key={title} title={title}>
          <p className="text-xs text-fg-secondary">{note}</p>
          <div className="grid grid-cols-4 gap-ds-4">
            {swatches.map(([name, hex]) => (
              <Swatch key={name} name={name} color={hex} />
            ))}
          </div>
        </Section>
      ))}
    </Page>
  ),
};

const COLOUR_TOKENS = (Object.keys(semantic) as SemanticToken[]).filter((name) =>
  /^(canvas|surface|glass$|glass-solid|text|link|action|attention|selected|on-|needs|focus|fill|divider|border|status|scrim|selection)/.test(
    name,
  ),
);

/** Each semantic colour in light and dark, with the literal value it resolves to. */
export const Semantic: Story = {
  render: () => {
    const light = resolveSemantic("light");
    const dark = resolveSemantic("dark");
    return (
      <Page
        title="Colour: semantic"
        lead="What a colour is for. Components use only these. Colour themes in Settings map onto them; Signal is the default."
      >
        <div className="grid grid-cols-[200px_1fr_1fr] gap-x-ds-4 gap-y-ds-2 text-xs">
          <span className="font-semibold">Token</span>
          <span className="font-semibold">Light</span>
          <span className="font-semibold">Dark</span>
          {COLOUR_TOKENS.map((name) => (
            <div key={name} className="contents">
              <span className="font-mono">--ds-{name}</span>
              <Swatch name="" color={light[name]} />
              <Swatch name="" color={dark[name]} />
            </div>
          ))}
        </div>
      </Page>
    );
  },
};

const hexOf = (rgb: readonly number[]) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Attention in every colour Supervisor can have: the pill with the ink or white on it, and the small mark. */
export const AttentionColours: Story = {
  name: "Attention",
  // Pill text is chosen by perceived contrast (APCA), which the WCAG ratio disagrees with on white
  // over a mid-bright colour, so axe's 4.5 rule is off here; attention-colour.test.ts holds the pills.
  parameters: { a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } } },
  render: () => (
    <Page
      title="Colour: attention"
      lead="Attention uses one colour: the Supervisor bot's colour, yellow by default. Pill text is ink or white by perceived contrast: the larger Lc, at 60 or more. Where neither reaches 60 the pill alone is a little darker. The small mark is the colour itself on dark, and on light the colour with as much ink as 3:1 takes."
    >
      <table className="w-full text-left text-xs tabular-nums">
        <thead>
          <tr className="text-fg-secondary">
            {[
              "Colour",
              "Pill",
              "Text",
              "Lc ink",
              "Lc white",
              "Pill only",
              "Lc on the pill",
              "WCAG",
              "Mark",
              "Mark on light",
            ].map((heading) => (
              <th key={heading} className="py-ds-1 pr-ds-3 font-medium whitespace-nowrap">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {BOT_PALETTES.map(({ id, label, rgb }) => {
            const { ink, white } = primitive.color;
            const colour = hexOf(rgb);
            const { fill, text } = attentionPill(rgb);
            const mark = attentionMarkOnLight(rgb);
            return (
              <tr key={id} data-attention-colour="" style={attentionVars(rgb)}>
                <td className="py-ds-1 pr-ds-3 whitespace-nowrap">
                  <span className="flex items-center gap-ds-2">
                    <span
                      aria-hidden="true"
                      className="size-ds-4 rounded-ds-xs"
                      style={{ backgroundColor: colour }}
                    />
                    {label} <span className="font-mono text-fg-secondary">{colour}</span>
                  </span>
                </td>
                <td className="pr-ds-3">
                  <span className="inline-flex h-ds-5 items-center rounded-ds-pill bg-attention px-ds-2 font-medium whitespace-nowrap text-on-attention">
                    Needs you
                  </span>
                </td>
                <td>{text === ink ? "Ink" : "White"}</td>
                <td>{perceivedContrast(ink, colour).toFixed(1)}</td>
                <td>{perceivedContrast(white, colour).toFixed(1)}</td>
                <td className="font-mono">{fill === colour ? "" : fill}</td>
                <td>{perceivedContrast(text, fill).toFixed(1)}</td>
                <td>{contrastRatio(text, fill).toFixed(2)}</td>
                <td>
                  <StatusMark status="needs-you" label="Needs you" />
                </td>
                <td className="font-mono whitespace-nowrap">
                  {mark} {contrastRatio(mark, resolveSemantic("light").canvas).toFixed(2)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Page>
  ),
};

const BLUE_SUPERVISOR = { ...DEFAULT_APPEARANCE, palette: "blue" };

function WithBlueSupervisor() {
  useSupervisorAttention(BLUE_SUPERVISOR);
  return (
    <Page
      title="Colour: attention follows Supervisor"
      lead="The same marks once Supervisor is blue: the tokens change on the document, so everything does."
    >
      <div className="flex items-center gap-ds-4">
        <span
          data-testid="pill"
          className="inline-flex h-ds-5 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention"
        >
          Needs you
        </span>
        <CountMark count={3} tone="needs-you" label="need you" />
        <StatusMark status="needs-you" label="Needs you" />
      </div>
    </Page>
  );
}

/** A saved look changes attention everywhere: what team/supervisor-attention.ts does. */
export const AttentionFollowsSupervisor: Story = {
  render: () => <WithBlueSupervisor />,
  play: async ({ canvas }) => {
    const pill = getComputedStyle(canvas.getByTestId("pill"));
    await waitFor(() => expect(pill.backgroundColor).toBe("rgb(51, 106, 255)"));
    await expect(pill.color).toBe("rgb(255, 255, 255)");
  },
};

/** Every text and control pair the system promises, measured (the same check runs as a test). */
const ratio = (result: ContrastResult) =>
  `${result.ratio.toFixed(2)} (${result.kind === "disabled" ? "exempt" : `needs ${result.needs}`})`;

export const Contrast: Story = {
  render: () => {
    const report = contrastReport();
    return (
      <Page
        title="Colour: contrast"
        lead="Text needs 4.5:1, controls and large text 3:1, in light and dark; disabled controls are exempt. design-system/contrast.test.ts fails if a token change breaks one."
      >
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-fg-secondary">
              <th className="py-1 font-medium">Use</th>
              <th className="font-medium">Pair</th>
              <th className="font-medium">Light</th>
              <th className="font-medium">Dark</th>
            </tr>
          </thead>
          <tbody>
            {report
              .filter((result) => result.mode === "light")
              .map((result) => {
                const dark = report.find(
                  (other) =>
                    other.mode === "dark" &&
                    other.fg === result.fg &&
                    other.bg === result.bg &&
                    other.use === result.use,
                );
                return (
                  <tr key={`${result.use}-${result.bg}`}>
                    <td className="py-0.5">{result.use}</td>
                    <td className="font-mono">
                      {result.fg} on {result.bg}
                    </td>
                    <td>{ratio(result)}</td>
                    <td>{dark ? ratio(dark) : ""}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </Page>
    );
  },
};

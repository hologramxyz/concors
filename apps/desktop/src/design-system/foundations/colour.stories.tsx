import type { Meta, StoryObj } from "@storybook/react-vite";

import { contrastReport, type ContrastResult } from "../contrast";
import { primitive, resolveSemantic, semantic, type SemanticToken } from "../tokens";
import { Page } from "./page";

const meta: Meta = { title: "Foundations/Colour", parameters: { layout: "fullscreen" } };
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
      </span>
    </div>
  );
}

const flat = (node: object, path: string[] = []): [string, string][] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "object"
      ? flat(value, [...path, key])
      : [[[...path, key].join("."), String(value)]],
  );

/** The raw palette: Signal (the attention yellow and its amber, the selection lilac, ink, paper), the light and dark greys, status colours. */
export const Primitives: Story = {
  render: () => (
    <Page
      title="Colour: primitives"
      lead="The raw palette. Nothing uses these directly except the semantic tokens. Dark greys have red = green = blue."
    >
      <div className="grid grid-cols-4 gap-ds-4">
        {flat(primitive.color).map(([name, color]) => (
          <Swatch key={name} name={name} color={color} />
        ))}
      </div>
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

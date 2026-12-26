/**
 * Finds files an agent names in plain text ("Saved to docs/plan.md"). The chat turns these into
 * links and the daemon keeps a copy of each when the reply completes, so both must agree on what
 * counts as a mention.
 *
 * It is deliberately narrow, since a word wrongly linked is worse than a path left plain: a path
 * with a slash must end in an extension, and a bare name only counts with a known file extension.
 */

/** Extensions a bare name needs to count as a file: words like "Node.js" or "concors.dev" do not. */
const BARE_EXTENSIONS = new Set(
  (
    "md mdx txt rst json jsonc json5 yaml yml toml ini env csv tsv log ts tsx mts cts js jsx mjs " +
    "cjs py ipynb rb go rs java kt kts swift cc cpp hpp cs php sh zsh bash fish ps1 sql html htm " +
    "css scss sass less vue svelte astro xml svg png jpg jpeg gif webp avif ico bmp pdf mp4 mov " +
    "webm m4v mp3 wav lock zip gz tgz tar docx xlsx pptx proto graphql gql tf hcl dart lua scala " +
    "ex exs erl hs ml nix conf cfg plist gradle patch diff"
  ).split(" "),
);

/** Names that read as products rather than files. */
const NOT_FILES = /^(?:node|next|nuxt|vue|react|three|express|deno|bun|chart|d3|p5)\.js$/i;

const SEGMENT = String.raw`[\w@+-][\w.@+-]*`;
const LINE = String.raw`(?::\d+(?::\d+)?)?`;
// A path with a slash ends in an extension; a bare name is checked against BARE_EXTENSIONS.
const NAME = String.raw`[\w@+-][\w.@+-]*\.[A-Za-z\d]{1,10}`;
const PATH = String.raw`(?:\.{1,2}\/(?:${SEGMENT}\/)*|\/?(?:${SEGMENT}\/)+)${NAME}`;
const BARE = String.raw`[\w@+-][\w.@+-]*\.([A-Za-z\d]{1,10})`;
const MENTION = new RegExp(
  String.raw`(?<![\w/.~:@\\-])(?:(${PATH})|(${BARE}))(${LINE})(?![\w/@\\-]|\.[\w])`,
  "g",
);

export interface FileMention {
  start: number;
  end: number;
  /** The mention as written, line suffix included, which is what the link points at. */
  href: string;
}

function isBareFile(name: string, extension: string): boolean {
  return BARE_EXTENSIONS.has(extension.toLowerCase()) && !NOT_FILES.test(name);
}

/** The file mentions in a run of plain text, in order. */
export function findFileMentions(text: string): FileMention[] {
  const found: FileMention[] = [];
  for (const match of text.matchAll(MENTION)) {
    const [whole, path, bare, extension = ""] = match;
    if (!path && !(bare && isBareFile(bare, extension))) continue;
    found.push({ start: match.index, end: match.index + whole.length, href: whole });
  }
  return found;
}

/** Whether a piece of inline code is, as a whole, a file mention. */
export function isFileMention(code: string): boolean {
  const [only, ...rest] = findFileMentions(code.trim());
  return !rest.length && only?.href === code.trim();
}

/** The key a kept copy of a named file is stored under: the mention without its line suffix. */
export function namedFileSource(href: string): string {
  return "file:" + href.replace(/:\d+(?::\d+)?$/, "").replace(/^(?:\.\/)+/, "");
}

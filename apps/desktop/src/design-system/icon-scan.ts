/**
 * Reads the app's source for its icons: every lucide icon it draws, at what size and in what
 * colour. Node only, for scripts/icon-inventory.ts and icons.test.ts; the app never imports it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export interface IconUse {
  /** The lucide icon's own name (aliases such as XIcon or Loader2 resolved). */
  name: string;
  file: string;
  /** "12", "14", "16" or "20"; "inherits" when a parent rule or the 16px default sizes it. */
  size: string;
  /** The size as written, for the checks. */
  sizeSource: string;
  /** The text or status token class, or "inherits". */
  color: string;
  strokeWidth: boolean;
  /** A palette colour or a hex written on the icon, rather than a token. */
  rawColor: boolean;
}

/** lucide's other names for the same icon. */
const ALIASES: Record<string, string> = {
  CheckIcon: "Check",
  ChevronRightIcon: "ChevronRight",
  SearchIcon: "Search",
  XIcon: "X",
  XCircle: "CircleX",
  Loader2: "LoaderCircle",
  ArrowUpCircle: "CircleArrowUp",
  TerminalSquare: "SquareTerminal",
  MapIcon: "Map",
};

const SCALE: Record<string, string> = { xs: "12", sm: "14", md: "16", lg: "20", empty: "32" };

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name) && !/\.(stories|test)\.tsx?$/.test(entry.name))
      out.push(path);
  }
  return out;
}

/** The opening tag starting at `start`, up to its closing `>` (not the one in `=>`). */
function openingTag(source: string, start: number) {
  let depth = 0;
  let i = start + 1;
  for (; i < source.length; i++) {
    const c = source[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && source[i - 1] !== "=") break;
  }
  return source.slice(start, i);
}

export function scanIcons(src: string): IconUse[] {
  const uses: IconUse[] = [];
  for (const path of sourceFiles(src)) {
    const source = readFileSync(path, "utf8");
    const local = new Map<string, string>();
    for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g))
      for (const part of (m[1] ?? "").split(",")) {
        const [orig, alias] = part.trim().split(/\s+as\s+/);
        if (
          !orig ||
          orig.startsWith("type ") ||
          /^(LucideProvider|LucideIcon|LucideProps)$/.test(orig)
        )
          continue;
        local.set(alias ?? orig, ALIASES[orig] ?? orig);
      }
    if (!local.size) continue;
    const drawn = new Set<string>();
    for (const m of source.matchAll(/<([A-Z]\w*)\b/g)) {
      const name = local.get(m[1] ?? "");
      if (!name) continue;
      drawn.add(m[1] ?? "");
      const tag = openingTag(source, m.index);
      const token = tag.match(/(?<![\w-])size-ds-icon-(xs|sm|md|lg|empty)(?![\w-])/);
      const prop = tag.match(/\bsize=\{([^}]+)\}/);
      const other = tag.match(/(?<![\w-])(size-[\w.[\]()-]+|[hw]-[\d.]+)(?=[\s"`'}])/);
      const sizeSource = token?.[0] ?? (prop ? `size={${prop[1]}}` : (other?.[1] ?? "inherits"));
      const size = token
        ? (SCALE[token[1] ?? ""] ?? "?")
        : prop && /^\d+$/.test(prop[1] ?? "")
          ? (prop[1] ?? "?")
          : prop
            ? "prop"
            : other
              ? "other"
              : "inherits";
      const color =
        tag.match(
          /(?<![\w-])text-(fg-(primary|secondary|tertiary)|status-[a-z]+(?:-mark)?|on-\w+)(?![\w-])/,
        )?.[0] ?? "inherits";
      uses.push({
        name,
        file: relative(src, path),
        size,
        sizeSource,
        color,
        strokeWidth: /\b(strokeWidth|absoluteStrokeWidth)=/.test(tag),
        rawColor:
          /(?<![\w-])(text|fill|stroke)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}/.test(
            tag,
          ) || /#[0-9a-fA-F]{3,8}\b/.test(tag),
      });
    }
    // Icons handed to another component (`icon: GitMerge`), which draws them at its own size.
    for (const [alias, name] of local) {
      if (drawn.has(alias)) continue;
      const mentions = source.match(new RegExp(`\\b${alias}\\b`, "g"))?.length ?? 0;
      if (mentions > 1)
        uses.push({
          name,
          file: relative(src, path),
          size: "inherits",
          sizeSource: "passed as a component",
          color: "inherits",
          strokeWidth: false,
          rawColor: false,
        });
    }
  }
  return uses.sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
}

export interface IconEntry {
  name: string;
  sizes: string[];
  colors: string[];
  uses: number;
}

/** One entry per icon: the sizes and colours it is drawn at, and how often. */
export function iconInventory(uses: IconUse[]): IconEntry[] {
  const byName = new Map<string, IconEntry>();
  for (const use of uses) {
    const entry = byName.get(use.name) ?? { name: use.name, sizes: [], colors: [], uses: 0 };
    if (!entry.sizes.includes(use.size)) entry.sizes.push(use.size);
    if (!entry.colors.includes(use.color)) entry.colors.push(use.color);
    entry.uses++;
    byName.set(use.name, entry);
  }
  return [...byName.values()].map((entry) => ({
    ...entry,
    sizes: entry.sizes.sort(),
    colors: entry.colors.sort(),
  }));
}

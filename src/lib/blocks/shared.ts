/**
 * What every teaching block (src/lib/blocks/*.ts) is built from: hast nodes, the fence's
 * meta string, the framed card, and the error that turns a typo into a red box.
 */

export type Hast = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Hast[];
  data?: Record<string, unknown>;
};
export type Child = Hast | string | false | null | undefined;

const toNodes = (children: (Child | Child[])[]): Hast[] =>
  children.flat().flatMap((child) => (child ? [typeof child === 'string' ? { type: 'text', value: child } : child] : []));

/** h('a', { href, className: ['x'] }, 'text', child, …) ; strings become text nodes, falsy children are skipped, arrays are flattened */
export function h(tagName: string, properties: Record<string, unknown> = {}, ...children: (Child | Child[])[]): Hast {
  return { type: 'element', tagName, properties, children: toNodes(children) };
}

/**
 * `table[key]` for a key the author typed. Every object also answers to `constructor`, `toString`
 * and the like; those are not entries of the table.
 */
export const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/**
 * `[[name]]` or `[[id|shown text]]` in an article: a glossary term marked by hand. Here, with no
 * imports from node, because src/lib/markdown/glossary.ts marks it and src/lib/summary.ts,
 * which the editor loads in the browser, has to read it as the text it shows.
 */
export const TERM_LINK = String.raw`\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]`;

// `code`, [text](url) whose url may hold one level of parentheses, as Wikipedia links do, or a term.
const INLINE = new RegExp(String.raw`\`([^\`]+)\`|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|${TERM_LINK}`, 'g');

/**
 * Text with `code` spans and [text](url) links. A `[[term]]` becomes the words it shows: the
 * glossary plugin, which alone can explain a term, never reads inside a block. `keepTerms`
 * leaves it as written, for text that plugin is still going to read.
 */
export function inline(text: string, keepTerms = false): Hast[] {
  const out: Child[] = [];
  let plain = '';
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, code, label, url, term, shown] = match;
    if (term !== undefined && keepTerms) continue;
    plain += text.slice(last, match.index);
    last = match.index + whole.length;
    if (term !== undefined) {
      plain += (shown ?? term).trim();
      continue;
    }
    out.push(plain, code === undefined ? h('a', { href: url }, label) : h('code', {}, code));
    plain = '';
  }
  return toNodes([out, plain + text.slice(last)]);
}

/**
 * Wrong syntax in a block. The dispatcher shows it in place of the block as "บรรทัด N: …"
 * above the block's text; line 0 means the block as a whole. `shown` replaces that text when
 * the text itself must not be published, as with a flag written out in a challenge.
 */
export class BlockError extends Error {
  line: number;
  shown?: string;
  constructor(line: number, message: string, shown?: string) {
    super(message);
    this.line = line;
    this.shown = shown;
  }
}

/** The colours a line of any block, or a cell of a memory diagram, may end in. */
export const COLORS = ['red', 'green', 'blue', 'gold', 'dim'] as const;

/** Cuts a trailing ` #red` or ` #Red` off a line. A #word that is not a colour stays in the text. */
export function takeColor(text: string): { text: string; color?: string } {
  const match = /(?:^|\s)#(\w+)\s*$/.exec(text);
  const color = match?.[1].toLowerCase();
  if (!match || !(COLORS as readonly string[]).includes(color!)) return { text };
  return { text: text.slice(0, match.index).trimEnd(), color };
}

/**
 * What the blocks of one document know of each other. An exercise's solved state is saved under
 * its id (src/scripts/practice.ts), so two on a page with one id would be solved together.
 */
export interface Page {
  exercises: Set<string>;
  /**
   * Every ```bits block of the document that has an id, with the names it gives to values. Read
   * before any block is drawn, so a ```graph block above the ```bits block it watches knows them too.
   */
  bits: Map<string, Map<number, string>>;
}

/** Takes an exercise id for one block; a second block asking for it is told so on `line`. */
export function claimExercise(page: Page, id: string, line: number, message: string) {
  if (page.exercises.has(id)) throw new BlockError(line, message);
  page.exercises.add(id);
}

export interface Meta {
  title?: string;
  lines: Set<number>;
  marks: string[];
  options: Record<string, string>;
  flags: Set<string>;
}

// One word of the text after ```lang: key="value", key=value, {lines}, "text" or a bare flag.
const META = /(?:([\w-]+)=)?(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|(\S+))/g;
/** No fence is longer than this; it keeps a typo such as {1-99999999} from filling memory. */
const MAX_LINE = 9999;

function addLines(lines: Set<number>, range: string) {
  for (const part of range.split(',')) {
    const numbers = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!numbers) continue;
    const first = Number(numbers[1]);
    const last = Math.min(Number(numbers[2] ?? first), MAX_LINE);
    for (let line = first; line <= last; line++) lines.add(line);
  }
}

/**
 * `title="a" tab="C"` with key `tab` -> `C`, and the meta without that word. Read word by word,
 * so `tab=` inside the quotes of another option is part of that option.
 */
export function takeOption(meta: string, key: string): { value?: string; meta: string } {
  for (const match of meta.matchAll(META)) {
    if (match[1] !== key) continue;
    const rest = meta.slice(0, match.index).trimEnd() + meta.slice(match.index + match[0].length);
    return { value: match[2] ?? match[3] ?? match[4] ?? match[5], meta: rest.trim() };
  }
  return { meta };
}

/** `title="x" {2,4-5} "text" fold=12 raw` -> title, lines, marks, options.fold, flags raw */
export function parseMeta(meta: string): Meta {
  const out: Meta = { lines: new Set(), marks: [], options: {}, flags: new Set() };
  for (const [, key, double, single, range, bare] of meta.matchAll(META)) {
    const quoted = double ?? single;
    if (key === 'title') out.title = quoted ?? range ?? bare;
    else if (key) out.options[key] = quoted ?? range ?? bare;
    else if (range !== undefined) addLines(out.lines, range);
    else if (quoted !== undefined) out.marks.push(quoted);
    else out.flags.add(bare);
  }
  return out;
}

/**
 * The framed card every block uses. `actions` sit at the right end of the title bar. A title
 * given as text is the author's, and is read like a note: `code`, links, and [[terms]] as their words.
 */
export function card(
  options: { kind: string; title: Child | Child[]; actions?: Child[]; props?: Record<string, unknown> },
  ...body: (Child | Child[])[]
): Hast {
  const { className, ...props } = options.props ?? {};
  const title = [options.title].flat().flatMap((part) => (typeof part === 'string' ? inline(part) : part));
  return h(
    'div',
    { ...props, className: ['not-prose', 'blk', `blk-${options.kind}`, ...(Array.isArray(className) ? className : [])] },
    h(
      'div',
      { className: ['blk-bar'] },
      h('span', { className: ['blk-title'] }, title),
      h('span', { className: ['blk-actions'] }, options.actions ?? []),
    ),
    ...body,
  );
}

/**
 * For a box that scrolls sideways when its text is wider than the card: without a mouse it can
 * only be scrolled once it has focus, and a screen reader should say what took the focus.
 */
export const scrollable = (label: string) => ({ tabIndex: 0, role: 'group', ariaLabel: label });

/** <button type="button" class="blk-btn" data-copy="text">label</button> */
export function copyButton(text: string, label: string): Hast {
  return h('button', { type: 'button', className: ['blk-btn'], dataCopy: text }, label);
}

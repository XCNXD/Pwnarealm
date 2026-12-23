import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineHastPlugin, type PluginFactoryContext } from 'satteri';
import { parse } from 'yaml';
import { h, inline, TERM_LINK, type Hast } from '../blocks/shared.ts';

/**
 * Words from src/content/glossary.yaml explain themselves where they are first used:
 *
 *   ใช้ ROP เพื่อข้าม NX          the first `ROP` and the first `NX` of the page get a tooltip
 *   เรียกว่า [[canary]]           marked by hand, also where nothing is marked automatically
 *   หา [[rop|gadget ที่ต้องใช้]]    marked with other words: the id, then the text to show
 *
 * Names are found only in running text (paragraphs, list items, table cells). `[[...]]` works
 * anywhere but in code: with a tooltip in captions, callout titles and table headers, and as the
 * bare words in links, headings and fold titles, which are something to click or to list in the
 * outline already. A teaching block reduces `[[...]]` in its notes to the words itself (`inline`
 * in src/lib/blocks/shared.ts), since this plugin runs before the blocks exist. Frontmatter
 * `glossary: false` keeps the page free of automatic marks; `[[...]]` still works there.
 *
 * A name is found in any case, except one written in capitals only: `GOT` is not the "got" of
 * "got it", so GOT, NX, PIE and the like match exactly as written.
 *
 * The definition is inside the marked word as a real element, so it shows with :hover and
 * :focus-within alone; src/scripts/practice.ts only moves it to where it fits on the screen.
 */
interface Term {
  id: string;
  term: string;
  aliases?: string[];
  short: string;
  link?: string;
}

interface Glossary {
  byId: Map<string, Term>;
  /** Every term and alias: an acronym as written, any other name in lower case. */
  byName: Map<string, Term>;
  /** Finds `[[...]]` and, in the second regex, also every name. */
  explicit: RegExp;
  all: RegExp;
}

const FILE = fileURLToPath(new URL('../../content/glossary.yaml', import.meta.url));
const WORD = /[A-Za-z0-9_]/;
/**
 * How the text under an element is read:
 *   running   names are found, and `[[...]]`; both get a tooltip
 *   marked    only `[[...]]`, with a tooltip
 *   bare      only `[[...]]`, which leaves just its words: no tooltip inside something to click
 */
type Reading = 'running' | 'marked' | 'bare';
const RUNNING = new Set(['p', 'li', 'td']);
const BARE = new Set(['a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary', 'button']);
/** Not read at all: code blocks, and whatever draws itself (a block, a row of badges). */
const isClosed = (node: Hast) => node.tagName === 'pre' || hasClass(node, ['not-prose']);

/** A line break in the Markdown source inside "stack canary" is still that term. */
const spaced = (name: string) => name.trim().replace(/\s+/g, ' ');

/** Two capitals or more and no small letter: GOT, NX, PLT/GOT. */
const isAcronym = (name: string) => /[A-Z].*[A-Z]/.test(name) && name === name.toUpperCase();

/**
 * One alternative of the search: a Latin name only as a whole word (`PIE` not in `pies`),
 * while Thai, which has no spaces, may touch it: `ใช้ROPได้` matches. Letters of an acronym
 * stand for themselves, those of any other name for both of their cases. That is spelled out
 * per letter because one regex has to hold both kinds.
 */
function nameSource(name: string) {
  const exact = isAcronym(name);
  const body = Array.from(name, (char) => {
    if (char === ' ') return '\\s+';
    const lower = char.toLowerCase();
    const upper = char.toUpperCase();
    return exact || lower === upper ? char.replace(/[.*+?^${}()|[\]\\]/, '\\$&') : `[${lower}${upper}]`;
  }).join('');
  const before = WORD.test(name[0]) ? '(?<![A-Za-z0-9_])' : '';
  const after = WORD.test(name.at(-1)!) ? '(?![A-Za-z0-9_])' : '';
  return before + body + after;
}

function compile(terms: Term[]): Glossary {
  const byName = new Map<string, Term>();
  for (const term of terms) {
    for (const name of [term.term, ...(term.aliases ?? [])].map(spaced)) {
      byName.set(isAcronym(name) ? name : name.toLowerCase(), term);
    }
  }
  // Longest first, so `stack canary` wins over `canary` at the same place.
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(nameSource);
  return {
    byId: new Map(terms.map((term) => [term.id, term])),
    byName,
    explicit: new RegExp(TERM_LINK, 'g'),
    all: new RegExp([TERM_LINK, ...names].join('|'), 'g'),
  };
}

/** The term a piece of text names: as an acronym when written like one, else whatever its case. */
function find({ byName }: Glossary, written: string) {
  const name = spaced(written);
  return byName.get(name) ?? byName.get(name.toLowerCase());
}

let cache: { mtime: number; glossary: Glossary } | undefined;

/** Read again only when the file changed, so the editor's preview follows edits without a restart. */
function load() {
  const mtime = statSync(FILE).mtimeMs;
  if (cache?.mtime !== mtime) cache = { mtime, glossary: compile(parse(readFileSync(FILE, 'utf8')) ?? []) };
  return cache.glossary;
}

const text = (value: string): Hast => ({ type: 'text', value });

const hasClass = (node: Hast, names: string[]) => {
  const classes = node.properties?.className;
  return Array.isArray(classes) && names.some((name) => classes.includes(name));
};

/** How a child is read, given how its parent is. Bare holds all the way down: a paragraph inside a fold title is still its title. */
function readingOf(child: Hast, parent: Reading): Reading {
  if (parent === 'bare' || BARE.has(child.tagName!)) return 'bare';
  // A callout's title is a <p>, and a caption may hold one; neither is where names are looked for.
  if (child.tagName === 'figcaption' || hasClass(child, ['callout-title'])) return 'marked';
  return RUNNING.has(child.tagName!) ? 'running' : parent;
}

/** The plugin for one document: `seen` is what makes a term marked only the first time. */
function marker(glossary: Glossary, auto: boolean) {
  const seen = new Set<string>();
  let count = 0;

  const marked = (term: Term, ...shown: Hast[]) => {
    const tip = `gl-${++count}`;
    return h(
      'span',
      { className: ['gl'], tabIndex: 0, dataTerm: term.id, ariaDescribedBy: tip },
      shown,
      // Search results and copied text should hold the article's words, not every definition.
      h(
        'span',
        { className: ['gl-tip'], role: 'tooltip', id: tip, dataPagefindIgnore: true },
        h('b', {}, term.term),
        ' ',
        inline(term.short),
        term.link && [' ', h('a', { href: term.link }, 'อ่านต่อ')],
      ),
    );
  };

  /** The first automatic match of a term on the page, or nothing when it was marked before. */
  const first = (name: string) => {
    const term = find(glossary, name);
    if (!term || seen.has(term.id)) return undefined;
    seen.add(term.id);
    return term;
  };

  const explicit = (written: string, name: string, shown: string | undefined, reading: Reading) => {
    const term = glossary.byId.get(name.trim()) ?? find(glossary, name);
    if (!term) {
      return h('span', { className: ['gl-unknown'], title: `ไม่มี "${name.trim()}" ใน glossary.yaml` }, written);
    }
    const words = text((shown ?? name).trim());
    // Not counted as seen: the reader has not been told what it means yet.
    if (reading === 'bare') return words;
    seen.add(term.id);
    return marked(term, words);
  };

  const automatic = (written: string) => {
    const term = first(written);
    return term && marked(term, text(written));
  };

  /** A text node cut into plain text and marked terms; nothing when it holds no term. */
  const mark = (value: string, reading: Reading) => {
    const parts: Hast[] = [];
    let from = 0;
    for (const match of value.matchAll(auto && reading === 'running' ? glossary.all : glossary.explicit)) {
      // Group 1 is the name inside [[...]]; without it the match is a term in plain text.
      const node = match[1] === undefined ? automatic(match[0]) : explicit(match[0], match[1], match[2], reading);
      if (!node) continue;
      if (match.index > from) parts.push(text(value.slice(from, match.index)));
      parts.push(node);
      from = match.index + match[0].length;
    }
    if (!parts.length) return undefined;
    if (from < value.length) parts.push(text(value.slice(from)));
    return parts;
  };

  return defineHastPlugin({
    name: 'pwnarealm-glossary',
    // One walk in reading order rather than a visitor per tag: "first on the page" needs the order.
    before(root, ctx) {
      const walk = (parent: Hast, reading: Reading) => {
        for (const child of parent.children ?? []) {
          if (child.type === 'text') {
            const parts = mark(child.value ?? '', reading);
            if (parts) ctx.replaceNode(child as never, parts as never);
          } else if (child.tagName === 'code') {
            // Inline code names things too (`canary`), but only as a whole, never a part of it.
            const term = reading === 'running' && auto && first(ctx.textContent(child as never));
            if (term) ctx.wrapNode(child as never, marked(term) as never);
          } else if (child.type === 'element' && !isClosed(child)) {
            walk(child, readingOf(child, reading));
          }
        }
      };
      walk(root as unknown as Hast, 'marked');
    },
  });
}

export const glossary = (ctx: PluginFactoryContext) => {
  const { astro } = ctx.data as { astro?: { frontmatter?: { glossary?: unknown } } };
  return marker(load(), astro?.frontmatter?.glossary !== false);
};

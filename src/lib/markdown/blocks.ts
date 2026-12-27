import { defineHastPlugin } from 'satteri';
import { BlockError, h, own, parseMeta, takeOption, type Hast, type Meta, type Page } from '../blocks/shared.ts';
import { parse as parseMemory } from '../blocks/memory.ts';
import { render as payload } from '../blocks/payload.ts';
import { badges, parseChecksecWords, render as checksec } from '../blocks/checksec.ts';
import { render as session } from '../blocks/session.ts';
import { render as vmmap } from '../blocks/vmmap.ts';
import { render as tree } from '../blocks/tree.ts';
import { render as challenge } from '../blocks/challenge.ts';
import { render as quiz } from '../blocks/quiz.ts';
import { render as bits } from '../blocks/bits.ts';
import { diagram } from '../blocks/diagram.ts';

/**
 * A fenced block whose language names a teaching block is drawn at build time instead of
 * being shown as code:
 *
 *   ```payload title="ret2win"
 *   "A" * 40 | ถึง return address
 *   ```
 *
 * `memory` is the exception: its text is only checked here, then handed over untouched, and
 * `<pwn-memory>` (src/scripts/memory-viz.ts) reads it again in the browser to animate it.
 *
 * Any fence, these or ordinary code, may carry tab="ชื่อ" after the language. It is then wrapped
 * in <pwn-tab>, and neighbouring tabs become one tab set (src/scripts/reader.ts).
 *
 * Runs before Expressive Code, which would otherwise render the blocks as code.
 */
const BLOCKS: Record<string, (source: string, meta: Meta, page: Page) => Hast> = {
  memory,
  payload,
  checksec,
  gdb: session,
  console: session,
  vmmap,
  tree,
  challenge,
  quiz,
  bits,
  stack: diagram('stack'),
  flow: diagram('flow'),
  chain: diagram('chain'),
};

function memory(source: string): Hast {
  // For its errors alone: a typo is then a red box in the build like in every other block.
  parseMemory(source);
  // Without JavaScript the reader still sees the description as plain text. It is the source of
  // a drawing, not prose, so the page search leaves it out.
  return h('pwn-memory', { className: ['not-prose'] }, h('pre', { dataPagefindIgnore: true }, source));
}

/** What the author sees in place of a block that could not be read: the reason, then what was written. */
function errorBox(name: string, error: BlockError, source: string): Hast {
  const where = error.line > 0 ? `บรรทัด ${error.line}: ` : '';
  return h(
    'div',
    { className: ['not-prose', 'blk-error'], role: 'alert' },
    h('p', {}, h('b', {}, name), ` ${where}${error.message}`),
    // Long lines scroll inside the box, which a keyboard reaches only if it takes focus.
    h('pre', { tabIndex: 0 }, error.shown ?? source),
  );
}

function draw<T>(name: string, source: string, build: () => T): T | Hast {
  try {
    return build();
  } catch (error) {
    if (error instanceof BlockError) return errorBox(name, error, source);
    throw error;
  }
}

/** A plugin per document: `page` is how a block learns what the blocks before it have taken. */
export const blocks = () => {
  const page: Page = { exercises: new Set() };
  return defineHastPlugin({
    name: 'pwnarealm-blocks',
    element: {
      filter: ['pre'],
      visit(node) {
        const pre = node as Hast;
        const [code] = pre.children ?? [];
        if (code?.tagName !== 'code') return;
        const lang = String(code.data?.lang ?? '').toLowerCase();
        // The meta without the tab is for whoever renders the fence.
        const { value: tab, meta } = takeOption(String(code.data?.meta ?? ''), 'tab');
        const render = own(BLOCKS, lang);
        if (!render && tab === undefined) return;

        // The fence's text ends with the newline before the closing ```, which is not part of it.
        const source = (code.children?.[0]?.value ?? '').replace(/\n$/, '');
        const block = render
          ? draw(lang, source, () => render(source, parseMeta(meta), page))
          : // Ordinary code: Expressive Code reads the meta from here, now without the tab.
            { ...pre, children: [{ ...code, data: { ...code.data, meta } }] };
        return (tab === undefined ? block : h('pwn-tab', { name: tab }, block)) as never;
      },
    },
  });
};

// One line only: `.` stops at a line break, so a paragraph that goes on below never matches.
const CHECKSEC_LINE = /^checksec:[ \t]*(\S.*)$/i;

/**
 * A paragraph that is only the line `checksec: canary=off nx=on pie=off` becomes a row of badges.
 * A sentence that merely starts with "checksec:" stays a paragraph; a line with a misspelt
 * `key=value` becomes a red box, so the typo is seen.
 * Its own pass, before the glossary: the names of the protections are glossary terms, and a
 * marked term would no longer be plain text.
 */
export const checksecLine = defineHastPlugin({
  name: 'pwnarealm-checksec-line',
  element: {
    filter: ['p'],
    visit(node) {
      const children = (node as Hast).children ?? [];
      if (!children.every((child) => child.type === 'text')) return;
      const source = children.map((child) => child.value).join('');
      const match = CHECKSEC_LINE.exec(source.trim());
      if (!match) return;
      return draw('checksec', source, () => {
        const list = parseChecksecWords(match[1]);
        // Not a list of protections: returning nothing leaves the paragraph as it is.
        return list && h('div', { className: ['not-prose', 'blk-badges'] }, badges(list));
      }) as never;
    },
  },
});

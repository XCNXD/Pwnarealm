import { defineHastPlugin } from 'satteri';
import { h, own, type Hast } from '../blocks/shared.ts';

/**
 * GitHub-style alerts:
 *
 *   > [!TIP] optional title
 *   > body
 *
 * become `<aside class="callout callout-tip">` with a title row. A `-` or `+` right after the
 * marker makes the callout fold, closed or open to begin with:
 *
 *   > [!SOLUTION]- เฉลยข้อ 1
 *   > body, hidden until the reader opens it
 *
 * which is a `<details class="callout callout-solution">` with the title as its summary.
 */
const KINDS: Record<string, string> = {
  NOTE: 'Note',
  TIP: 'Tip',
  IMPORTANT: 'Important',
  WARNING: 'Warning',
  CAUTION: 'Caution',
  HINT: 'คำใบ้',
  SOLUTION: 'เฉลย',
  QUESTION: 'คำถาม',
};

const MARKER = /^\s*\[!(\w+)\]([+-]?)[ \t]*/;

const text = (value: string): Hast => ({ type: 'text', value });
const isBlank = (node: Hast | undefined) => node?.type === 'text' && !node.value?.trim();

/** The title is the rest of the marker's line, with its inline formatting; the body starts on the next line. */
function splitFirstLine(children: Hast[]): [Hast[], Hast[]] {
  const title: Hast[] = [];
  for (const [i, child] of children.entries()) {
    if (child.tagName === 'br') return [title, children.slice(i + 1)];
    const value = child.type === 'text' ? (child.value ?? '') : '';
    const end = value.indexOf('\n');
    if (end < 0) {
      title.push(child);
      continue;
    }
    if (end > 0) title.push(text(value.slice(0, end)));
    return [title, [text(value.slice(end + 1)), ...children.slice(i + 1)]];
  }
  return [title, []];
}

export const callouts = defineHastPlugin({
  name: 'pwnarealm-callouts',
  element: {
    filter: ['blockquote'],
    visit(node) {
      const children = (node as Hast).children ?? [];
      const firstPara = children.find((c) => c.type === 'element');
      if (firstPara?.tagName !== 'p') return;
      const [firstText, ...others] = firstPara.children ?? [];
      if (firstText?.type !== 'text' || !firstText.value) return;
      const match = MARKER.exec(firstText.value);
      if (!match) return;
      const kind = match[1].toUpperCase();
      const name = own(KINDS, kind);
      if (name === undefined) return;

      const [title, rest] = splitFirstLine([text(firstText.value.slice(match[0].length)), ...others]);
      // A hard break at the end of the marker line leaves an empty text behind.
      while (isBlank(rest[0])) rest.shift();
      const body = children.flatMap((c) => {
        if (c !== firstPara) return [c];
        return rest.length ? [{ ...firstPara, children: rest }] : [];
      });

      const className = ['callout', `callout-${kind.toLowerCase()}`];
      const heading = title.every(isBlank) ? [name] : title;
      const content = h('div', { className: ['callout-body'] }, body);
      const fold = match[2];
      return (
        fold
          ? h('details', { className, open: fold === '+' }, h('summary', { className: ['callout-title'] }, heading), content)
          : h('aside', { className }, h('p', { className: ['callout-title'] }, heading), content)
      ) as never;
    },
  },
});

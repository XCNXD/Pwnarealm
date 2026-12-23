import { defineHastPlugin } from 'satteri';

/**
 * Diagrams written as plain text in a fenced block, so nobody has to draw ASCII art or paste HTML.
 *
 * A memory layout, one row per line as `address | content | note` (address and note are optional):
 *
 *   ```stack title="Stack ของ vuln()"
 *   rsp+0x20 | buff[32]
 *   ...
 *   ! rsp+0x48 | Return Address | เขียนทับตรงนี้
 *   ```
 *
 * Boxes joined by arrows, one chain per line. `name { a | b }` is a box with fields, bare text is a label:
 *
 *   ```chain
 *   fs:[0] -> play() { Next | Handler } -> main() { Next | Handler } -> 0xffffffff
 *   ```
 *
 * Steps or layers from top to bottom, joined by arrows. Rows are written like `stack` rows:
 *
 *   ```flow
 *   kernel32.dll | WriteFile()
 *   ntdll.dll | NtWriteFile() | ชั้นสุดท้ายใน User space
 *   --- syscall
 *   Kernel | ntoskrnl.exe
 *   ```
 *
 * In `stack` and `flow`, a line of `---` with an optional label draws a boundary across the diagram.
 *
 * A row or box that starts with `!` is red, `*` is the accent colour, `+` is green.
 * Backticks in a row render as inline code. The title cannot hold one: CommonMark forbids them in a fence's info string.
 */
type Node = {
  type: string;
  tagName?: string;
  value?: string;
  children?: Node[];
  properties?: Record<string, unknown>;
  data?: { lang?: string; meta?: string };
};

const TONES: Record<string, string> = { '!': 'dg-danger', '*': 'dg-accent', '+': 'dg-good' };

const el = (tagName: string, className: string[], children: Node[], properties: Record<string, unknown> = {}): Node => ({
  type: 'element',
  tagName,
  properties: { className, ...properties },
  children,
});
const text = (value: string): Node => ({ type: 'text', value });

function inline(value: string): Node[] {
  const parts = value.split('`');
  // An odd backtick stays literal rather than swallowing the rest of the cell.
  if (parts.length % 2 === 0) return [text(value)];
  return parts.flatMap((part, i) => (part ? [i % 2 ? el('code', [], [text(part)]) : text(part)] : []));
}

/** Splits a leading `!`, `*` or `+` off a row or box. */
function tone(raw: string): [string[], string] {
  const match = /^([!*+])\s+/.exec(raw);
  return match ? [[TONES[match[1]]], raw.slice(match[0].length)] : [[], raw];
}

const columns = (raw: string) => raw.split(/(?:^|\s+)\|(?:\s+|$)/).map((c) => c.trim());

const DIVIDER = /^-{3,}\s*(.*)$/;

function rows(lines: string[], arrows: boolean): Node[] {
  let joined = false;
  return lines.flatMap((line) => {
    const divider = DIVIDER.exec(line);
    if (divider) {
      joined = false;
      return [el('div', ['dg-divider'], divider[1] ? [el('span', [], inline(divider[1]))] : [])];
    }
    // A full three-column row, so the arrow sits under the box and the grid keeps its columns.
    const arrow = arrows && joined
      ? [el('div', ['dg-row'], [el('span', [], []), el('span', ['dg-down'], [text('↓')], { ariaHidden: 'true' }), el('span', [], [])])]
      : [];
    joined = true;
    return [...arrow, row(line)];
  });
}

function row(line: string): Node {
  if (line === '...') {
    return el('div', ['dg-row', 'dg-gap'], [el('span', ['dg-addr'], []), el('span', ['dg-cell'], [text('⋮')]), el('span', ['dg-note'], [])]);
  }
  const [tones, rest] = tone(line);
  const cols = columns(rest);
  const [addr, cell, ...note] = cols.length === 1 ? ['', cols[0]] : cols;
  return el('div', ['dg-row', ...tones], [
    el('span', ['dg-addr'], inline(addr)),
    el('span', ['dg-cell'], inline(cell)),
    el('span', ['dg-note'], inline(note.filter(Boolean).join(' | '))),
  ]);
}

const stack = (lines: string[]) => el('div', ['dg-stack'], rows(lines, false));
const flow = (lines: string[]) => el('div', ['dg-stack', 'dg-flow'], rows(lines, true));

function chain(lines: string[]): Node {
  const rows = lines.map((line) => {
    const nodes = line.split(/\s+->\s+/).flatMap((raw, i) => {
      const [tones, rest] = tone(raw.trim());
      const box = /^(.*?)\s*\{(.*)\}$/.exec(rest);
      const node = box
        ? el('div', ['dg-node', ...tones], [
            ...(box[1] ? [el('div', ['dg-node-name'], inline(box[1]))] : []),
            el('div', ['dg-node-cells'], columns(box[2].trim()).map((c) => el('span', ['dg-cell'], inline(c)))),
          ])
        : el('div', ['dg-label', ...tones], inline(rest));
      return i ? [el('span', ['dg-arrow'], [text('→')], { ariaHidden: 'true' }), node] : [node];
    });
    return el('div', ['dg-chain-row'], nodes);
  });
  return el('div', ['dg-chain'], rows);
}

const KINDS: Record<string, (lines: string[]) => Node> = { stack, flow, chain };

export const diagrams = defineHastPlugin({
  name: 'pwnarealm-diagrams',
  element: {
    filter: ['pre'],
    visit(node) {
      const [code, ...rest] = (node as Node).children ?? [];
      if (rest.length || code?.tagName !== 'code') return;
      const build = KINDS[code.data?.lang ?? ''];
      const source = code.children?.[0];
      if (!build || source?.type !== 'text') return;

      const lines = (source.value ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
      const title = /title="([^"]*)"/.exec(code.data?.meta ?? '')?.[1].trim();
      return el('figure', ['diagram', `diagram-${code.data?.lang}`], [
        el('div', ['dg-scroll'], [build(lines)]),
        ...(title ? [el('figcaption', [], [text(title)])] : []),
      ]) as never;
    },
  },
});

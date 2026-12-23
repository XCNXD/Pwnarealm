import { BlockError, h, inline, scrollable, takeColor } from './shared.ts';
import type { Hast, Meta } from './shared.ts';

/**
 * Still pictures written as plain text, so nobody has to draw ASCII art or paste HTML. For a picture
 * that changes step by step there is ```memory.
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
 * A row or box is coloured by what it starts with (`!` red, `*` the accent colour, `+` green) or,
 * as in every other block, by the colour it ends with: `#red #gold #green #blue #dim`.
 * Cells, notes and the title read `code`, [text](url) and [[terms]]. A title cannot hold a
 * backtick: CommonMark forbids them in a fence's info string.
 */
type Kind = 'stack' | 'flow' | 'chain';

const MARKS: Record<string, string> = { '!': 'dg-danger', '*': 'dg-accent', '+': 'dg-good' };
const COLORS: Record<string, string> = { red: 'dg-danger', gold: 'dg-accent', green: 'dg-good', blue: 'dg-info', dim: 'dg-dim' };

/** Splits the colour off a row or box: a leading mark, or a trailing colour, which wins when both are there. */
function tone(raw: string): [string[], string] {
  const mark = /^([!*+])\s+/.exec(raw);
  const { text, color } = takeColor(mark ? raw.slice(mark[0].length) : raw);
  const name = color ? COLORS[color] : mark && MARKS[mark[1]];
  return [name ? [name] : [], text];
}

const columns = (raw: string) => raw.split(/(?:^|\s+)\|(?:\s+|$)/).map((c) => c.trim());

const DIVIDER = /^-{3,}\s*(.*)$/;

function row(line: string): Hast {
  if (line === '...') {
    return h(
      'div',
      { className: ['dg-row', 'dg-gap'] },
      h('span', { className: ['dg-addr'] }),
      h('span', { className: ['dg-cell'] }, '⋮'),
      h('span', { className: ['dg-note'] }),
    );
  }
  const [tones, rest] = tone(line);
  const cols = columns(rest);
  const [addr, cell, ...note] = cols.length === 1 ? ['', cols[0]] : cols;
  return h(
    'div',
    { className: ['dg-row', ...tones] },
    h('span', { className: ['dg-addr'] }, inline(addr)),
    h('span', { className: ['dg-cell'] }, inline(cell)),
    h('span', { className: ['dg-note'] }, inline(note.filter(Boolean).join(' | '))),
  );
}

function rows(lines: string[], arrows: boolean): Hast[] {
  let joined = false;
  return lines.flatMap((line) => {
    const divider = DIVIDER.exec(line);
    if (divider) {
      joined = false;
      return [h('div', { className: ['dg-divider'] }, divider[1] && h('span', {}, inline(divider[1])))];
    }
    // A full three-column row, so the arrow sits under the box and the grid keeps its columns.
    const arrow =
      arrows && joined
        ? [h('div', { className: ['dg-row'] }, h('span'), h('span', { className: ['dg-down'], ariaHidden: 'true' }, '↓'), h('span'))]
        : [];
    joined = true;
    return [...arrow, row(line)];
  });
}

function chain(lines: string[]): Hast {
  return h(
    'div',
    { className: ['dg-chain'] },
    lines.map((line) =>
      h(
        'div',
        { className: ['dg-chain-row'] },
        line.split(/\s+->\s+/).flatMap((raw, i) => {
          const [tones, rest] = tone(raw.trim());
          const box = /^(.*?)\s*\{(.*)\}$/.exec(rest);
          const node = box
            ? h(
                'div',
                { className: ['dg-node', ...tones] },
                box[1] && h('div', { className: ['dg-node-name'] }, inline(box[1])),
                h('div', { className: ['dg-node-cells'] }, columns(box[2].trim()).map((c) => h('span', { className: ['dg-cell'] }, inline(c)))),
              )
            : h('div', { className: ['dg-label', ...tones] }, inline(rest));
          return i ? [h('span', { className: ['dg-arrow'], ariaHidden: 'true' }, '→'), node] : [node];
        }),
      ),
    ),
  );
}

const KINDS: Record<Kind, { draw: (lines: string[]) => Hast; empty: string; label: string }> = {
  stack: {
    draw: (lines) => h('div', { className: ['dg-stack'] }, rows(lines, false)),
    empty: 'ยังไม่มีช่อง เขียนบรรทัดละช่องเป็น address | ข้อมูล | หมายเหตุ',
    label: 'ภาพ memory layout',
  },
  flow: {
    draw: (lines) => h('div', { className: ['dg-stack', 'dg-flow'] }, rows(lines, true)),
    empty: 'ยังไม่มีขั้นตอน เขียนบรรทัดละขั้นเป็น ชื่อ | ข้อมูล | หมายเหตุ',
    label: 'ภาพขั้นตอน',
  },
  chain: {
    draw: chain,
    empty: 'ยังไม่มีกล่อง เขียนเป็น A -> ชื่อ { ช่อง | ช่อง } -> B',
    label: 'ภาพกล่องที่ต่อกัน',
  },
};

/** The renderer of one kind of diagram, as the block table in src/lib/markdown/blocks.ts wants it. */
export const diagram = (name: Kind) => (source: string, meta: Meta): Hast => {
  const kind = KINDS[name];
  const lines = source
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) throw new BlockError(0, kind.empty);
  const title = meta.title?.trim();
  return h(
    'figure',
    { className: ['diagram', `diagram-${name}`] },
    // A wide diagram scrolls sideways inside its figure, which a keyboard reaches only if it takes focus.
    h('div', { className: ['dg-scroll'], ...scrollable(kind.label) }, kind.draw(lines)),
    title && h('figcaption', {}, inline(title)),
  );
};

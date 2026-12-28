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

const MARKS: Record<string, string> = { '!': 'red', '*': 'gold', '+': 'green' };

/** Splits the colour off a row or box: a leading mark, or a trailing colour, which wins when both are there. */
function tone(raw: string): { text: string; color?: string } {
  const mark = /^([!*+])\s+/.exec(raw);
  const { text, color } = takeColor(mark ? raw.slice(mark[0].length) : raw);
  return { text, color: color ?? (mark ? MARKS[mark[1]] : undefined) };
}

const columns = (raw: string) => raw.split(/(?:^|\s+)\|(?:\s+|$)/).map((c) => c.trim());

const DIVIDER = /^-{3,}\s*(.*)$/;

interface Row {
  addr: string;
  cell: string;
  note: string;
  color?: string;
}
/** A line of `stack` or `flow`: a boundary, a `...` for what is left out, or a row. */
type Line = { divider: string } | 'gap' | Row;

function read(line: string): Line {
  const divider = DIVIDER.exec(line);
  if (divider) return { divider: divider[1] };
  if (line === '...') return 'gap';
  const { text, color } = tone(line);
  const cols = columns(text);
  const [addr, cell, ...note] = cols.length === 1 ? ['', cols[0]] : cols;
  return { addr, cell, note: note.filter(Boolean).join(' | '), color };
}

/** `rsp+0x20`, `ebp-8`, `+0x28` or a bare number: what it counts from, and how far. */
const OFFSET = /^(.*?)\s*(?:([+-]?)\s*(0x[\da-f]+|\d+))?$/i;
/** `buf[32]` */
const ARRAY = /\w\[(0x[\da-f]+|\d+)\]/i;

/**
 * Bytes in a row of `stack`, as far as the author's own numbers say: up to the address of the row
 * right below, or the length of the array it holds. 0 when they do not say.
 */
function sizeOf(row: Row, below: Line | undefined): number {
  if (row.addr && typeof below === 'object' && 'cell' in below && below.addr) {
    const [, base, sign, digits] = OFFSET.exec(row.addr)!;
    const [, nextBase, nextSign, nextDigits] = OFFSET.exec(below.addr)!;
    const at = (minus: string, value = '0') => (minus === '-' ? -BigInt(value) : BigInt(value));
    if (base === nextBase && (digits || nextDigits)) return Number(at(nextSign, nextDigits) - at(sign, digits));
  }
  return Number(ARRAY.exec(row.cell)?.[1] ?? 0);
}

/**
 * How much taller than one slot a row is drawn: a buffer is long, a saved register is not. Rows
 * whole pages apart are regions, and stay alike.
 */
const tallness = (bytes: number) => (bytes <= 8 || bytes >= 0x1000 ? undefined : bytes < 32 ? 1 : bytes < 64 ? 2 : 3);

/** Letters of a text side by side: a Thai vowel or tone mark takes no room of its own. */
const width = (text: string) => text.replace(/[`\p{M}]/gu, '').length;
/** Letters of its longest word. Thai has a place to break every few letters, so it makes no long one. */
const longest = (text: string) => Math.max(0, ...(text.match(/[^\s`\u0e00-\u0e7f]+/g) ?? []).map((word) => word.length));

/**
 * On a phone about 26 letters of a cell fit in a line, and the column of addresses beside the cells
 * takes up to 13 of its own, three quarters as wide. When some word would not fit, the address goes
 * above the text of the cell instead.
 */
function crowded(rows: Row[]): boolean {
  const addrs = rows.map((row) => row.addr);
  const beside = Math.min(13, Math.max(0, ...addrs.map(width)));
  return addrs.some((addr) => longest(addr) > 13) || rows.some((row) => beside * 0.75 + longest(row.cell) > 26);
}

const band = (props: Record<string, unknown>, addr: string, cell: string, note = ''): Hast =>
  h(
    'div',
    props,
    h('span', { className: ['dg-addr'] }, inline(addr)),
    h('div', { className: ['dg-band'] }, h('span', { className: ['dg-cell'] }, inline(cell)), note && h('span', { className: ['dg-note'] }, inline(note))),
  );

/** The line to the next box. */
const arrow = () => h('span', { className: ['dg-arrow'], ariaHidden: 'true' });

function rows(source: string[], flow: boolean): Hast {
  const lines = source.map(read);
  const wide = crowded(lines.filter((line) => typeof line === 'object' && 'cell' in line));
  const drawn = lines.flatMap((line, i): Hast[] => {
    if (typeof line === 'object' && 'divider' in line) {
      return [h('div', { className: ['dg-divider'] }, line.divider && h('span', {}, inline(line.divider)))];
    }
    const box =
      line === 'gap'
        ? band({ className: ['dg-row', 'dg-gap'] }, '', '⋯')
        : band(
            { className: ['dg-row'], dataColor: line.color, dataTall: flow ? undefined : tallness(sizeOf(line, lines[i + 1])) },
            line.addr,
            line.cell,
            line.note,
          );
    // A boundary may also stand between two ways a step can go, so no arrow crosses one.
    const above = lines[i - 1];
    const joined = flow && above && (above === 'gap' || 'cell' in above);
    return joined ? [arrow(), box] : [box];
  });
  return h('div', { className: ['dg-rows', ...(flow ? ['dg-flow'] : []), ...(wide ? ['dg-wide'] : [])] }, drawn);
}

/** The field that points to the next node; the first one when none has such a name. */
const POINTER = /^`?(?:fd|next|flink|ptr)\b/i;

function chain(lines: string[]): Hast {
  const drawn = lines.map((line) => {
    let named = false;
    /** Which field of the node before the arrow leaves from. */
    let pointer = 0;
    const links = line.split(/\s+->\s+/).map((raw, i) => {
      const { text, color } = tone(raw.trim());
      const box = /^(.*?)\s*\{(.*)\}$/.exec(text);
      const fields = box ? columns(box[2].trim()) : [];
      // The arrow is level, so in a shorter node it must still find a field to arrive at.
      const level = box ? Math.min(pointer, fields.length - 1) : pointer;
      pointer = Math.max(0, fields.findIndex((name) => POINTER.test(name)));
      if (box?.[1]) named = true;
      return h(
        'div',
        { className: ['dg-link'], ...(level > 0 && { style: `--field:${level}` }) },
        i > 0 && arrow(),
        box
          ? h(
              'div',
              { className: ['dg-node'], ...(color ? { dataColor: color } : { dataHue: 'lavender' }) },
              box[1] && h('div', { className: ['dg-name'] }, inline(box[1])),
              h('div', { className: ['dg-fields'] }, fields.map((name) => h('span', { className: ['dg-cell'] }, inline(name)))),
            )
          : h('div', { className: ['dg-label'], dataColor: color }, inline(text)),
      );
    });
    return h('div', { className: ['dg-chain-row', ...(named ? ['dg-named'] : [])] }, links);
  });
  return h('div', { className: ['dg-chain'] }, drawn);
}

const KINDS: Record<Kind, { draw: (lines: string[]) => Hast; empty: string; label: string }> = {
  stack: {
    draw: (lines) => rows(lines, false),
    empty: 'ยังไม่มีช่อง เขียนบรรทัดละช่องเป็น address | ข้อมูล | หมายเหตุ',
    label: 'ภาพ memory layout',
  },
  flow: {
    draw: (lines) => rows(lines, true),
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
    { className: ['not-prose', 'blk', 'diagram', `diagram-${name}`] },
    // A wide diagram scrolls sideways inside its figure, which a keyboard reaches only if it takes focus.
    h('div', { className: ['blk-scroll'], ...scrollable(kind.label) }, kind.draw(lines)),
    title && h('figcaption', {}, inline(title)),
  );
};

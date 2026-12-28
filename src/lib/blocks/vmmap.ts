import { BlockError, card, h, inline, takeColor } from './shared.ts';
import type { Hast, Meta } from './shared.ts';

/**
 * ```vmmap: the memory map of a process as a column, one soft segment per file.
 *
 *   ```vmmap title="ไม่มี PIE"
 *   aslr: on                                  adds the "รันใหม่" button (src/scripts/vmmap.ts)
 *   mark: 0x7fffffffdd60 = rsp #gold          a line in the region that holds the address
 *   0x400000 0x401000 r--p 1000 0 /home/kali/chall
 *   0x401000-0x402000 r-x chall | โค้ดของเรา #red
 *   ```
 *
 * Region lines are what pwndbg `vmmap`, gef `vmmap`, /proc/pid/maps and gdb `info proc mappings`
 * print, or hand-written `start-end perms name`. Their size, file offset, device and inode columns
 * are dropped: the size is worked out again and the rest does not matter to a reader. Headers, the
 * legend, prompt lines and `//` comments are skipped.
 *
 * src/scripts/vmmap.ts imports `humanSize` from here, so this module and what it imports must stay
 * free of work at load time: the browser would run it.
 */

type Kind = 'stack' | 'heap' | 'code' | 'lib' | 'other';
/** The region map every block shares (base.css): the colours a gdb session gives to addresses. */
const HUES: Record<Kind, string> = { code: 'terracotta', heap: 'teal', lib: 'lavender', stack: 'ochre', other: 'neutral' };
/** What ASLR does to a region: which of the independently placed parts of a process it belongs to. */
type Moves = 'pie' | 'heap' | 'mmap' | 'stack' | 'fixed';

interface Mark {
  line: number;
  address: bigint;
  label: string;
  color?: string;
}
interface Region {
  line: number;
  start: bigint;
  end: bigint;
  /** `r-x`, or empty when the listing has no permissions column (old gdb). */
  perms: string;
  name: string;
  note: string;
  color?: string;
  marks: Mark[];
}
interface Group {
  name: string;
  kind: Kind;
  regions: Region[];
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]|[\x01\x02]/g;

/** Terminal colours and readline's invisible markers carry nothing a reader needs. */
export const stripAnsi = (text: string) => text.replace(ANSI, '');

/**
 * Guessing what an address points into from its value alone, for Linux on x86-64 and i386.
 * A debugger knows the real memory map; a pasted listing only has the numbers, so these are habits
 * of the kernel, not facts:
 *
 *   0x400000 ..            non-PIE binary (old linkers put its data at 0x600000)
 *   0x800000 ..            brk heap of a non-PIE binary once ASLR moves it away from the binary
 *   0x55…, 0x56…           PIE binary. Its heap sits right behind it and looks the same, so both
 *                          count as code.
 *   0x7e… .. 0x7ffb…       mmap area: libc, ld.so and friends
 *   0x7ffc… .. 0x7fff…     stack
 *   0x7ffff0… .. 0x7ffff7… libraries again: gdb switches ASLR off, which loads them just below
 *                          0x7ffff8000000 while the stack stays at 0x7ffffff…
 *   i386: 0x08048000 binary, 0x09… heap, 0x565… PIE, 0xf7… libraries, 0xff8… stack
 *
 * A non-PIE heap right behind its binary (gdb without ASLR) counts as code, and a small constant
 * that happens to fall in a range is taken for an address.
 */
const RANGES: [from: bigint, to: bigint, kind: Exclude<Kind, 'other'>][] = [
  [0x400000n, 0x800000n, 'code'],
  [0x800000n, 0x8048000n, 'heap'],
  [0x8048000n, 0x9000000n, 'code'],
  [0x9000000n, 0xb000000n, 'heap'],
  [0x56555000n, 0x57000000n, 'code'],
  [0xf7000000n, 0xf8000000n, 'lib'],
  [0xff800000n, 0xffffe000n, 'stack'],
  [0x550000000000n, 0x570000000000n, 'code'],
  [0x7e0000000000n, 0x7ffc00000000n, 'lib'],
  [0x7ffc00000000n, 0x7ffff0000000n, 'stack'],
  [0x7ffff0000000n, 0x7ffff8000000n, 'lib'],
  [0x7ffff8000000n, 0x800000000000n, 'stack'],
];

export const guessKind = (value: bigint) => RANGES.find(([from, to]) => value >= from && value < to)?.[2];

const ADDRESSES = /^(?:(0x[0-9a-f]+)\s+(0x[0-9a-f]+)|((?:0x)?[0-9a-f]+)\s*-\s*((?:0x)?[0-9a-f]+))(?=\s|$)(.*)$/i;
const DIRECTIVE = /^(aslr|mark|title)\s*:\s*(.*)$/i;
/** Lines a paste brings along: the command that was typed, column headers, the legend. */
const SKIPPED = /^(?:(?:(?:pwndbg|gef)>|gef➤|\(gdb\)|\S*[$#])(?: |$)|LEGEND:|\[ ?Legend:|Start\b|process \d|Mapped address spaces)/i;
const PERMS = /^[r-][w-][x-][ps-]?$/;
const NUMBER = /^(?:0x)?[0-9a-f]+$/i;
const DEVICE = /^[0-9a-f]+:[0-9a-f]+$/i;

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];

/** 0x21000 -> "132 KB". Rounded down, with one decimal below ten, so a 127.99 TB hole reads "127 TB". */
export function humanSize(bytes: bigint): string {
  let unit = 0;
  while (unit < UNITS.length - 1 && bytes >> BigInt(10 * (unit + 1)) > 0n) unit++;
  const tenths = (bytes * 10n) >> BigInt(10 * unit);
  const whole = tenths / 10n;
  return `${whole}${whole < 10n && tenths % 10n ? `.${tenths % 10n}` : ''} ${UNITS[unit]}`;
}

const hex = (value: bigint) => `0x${value.toString(16)}`;
const address = (text: string) => BigInt(`0x${text.replace(/^0x/i, '')}`);
/** `/usr/lib/x86_64-linux-gnu/libc.so.6` is `libc.so.6` to a reader; `[stack]` stays as it is. */
const shortName = (name: string) => (name.startsWith('/') ? name.slice(name.lastIndexOf('/') + 1) : name);

/**
 * The columns after the two addresses. Where the permissions stand differs per tool:
 *   pwndbg           perms size offset file
 *   gef, gdb         [size] offset perms file
 *   /proc/pid/maps   perms offset device inode file
 *   old gdb          size offset file (no permissions at all)
 */
function describe(rest: string): { perms: string; name: string } {
  const words = rest.split(/\s+/).filter(Boolean);
  const at = words.findIndex((word) => PERMS.test(word));
  const found = at !== -1 && words.slice(0, at).every((word) => NUMBER.test(word));
  let tail = found ? words.slice(at + 1) : words;
  if (DEVICE.test(tail[1] ?? '')) tail = tail.slice(3);
  else if (NUMBER.test(tail[0] ?? '') && NUMBER.test(tail[1] ?? '')) tail = tail.slice(2);
  // `vmmap <address>` in pwndbg ends the line with the offset of that address; `mark:` says it better.
  return { perms: found ? words[at].slice(0, 3) : '', name: tail.join(' ').replace(/ \+0x[0-9a-f]+$/i, '') };
}

function kindOf(name: string): Kind {
  // The whole name, not a prefix: practice binaries are called `stack5` and `heap1`.
  if (/^(?:\[stack(?::\d+)?\]|stack)$/i.test(name)) return 'stack';
  if (/^\[?heap\]?$/i.test(name)) return 'heap';
  if (name === '' || name.startsWith('[')) return 'other';
  const library = /\.so(?:\.[\w.]+)?$|^(?:libc|ld)(?:[-.]|$)/.test(shortName(name)) || /\/lib(?:32|64|x32)?\//.test(name);
  return library ? 'lib' : 'code';
}

/** PIE binaries load at 0x55…/0x56… on x86-64 and at 0x56… on i386. */
const isPie = (start: bigint) => (start >= 0x550000000000n && start < 0x570000000000n) || (start >= 0x56000000n && start < 0x57000000n);

/**
 * Which part of the process a region moves with when ASLR places it again. Regions without a file
 * ([vdso], a library's bss) go with the region they touch, otherwise with whatever lives at their
 * address; [vsyscall] and anything else unknown stays.
 */
function movesOf(kind: Kind, region: Region, before?: { end: bigint; moves: Moves }): Moves {
  if (kind === 'stack' || kind === 'heap') return kind;
  if (kind === 'lib') return 'mmap';
  if (kind === 'code') return isPie(region.start) ? 'pie' : 'fixed';
  if (before?.end === region.start) return before.moves;
  const around = guessKind(region.start);
  return around === 'lib' ? 'mmap' : around === 'stack' ? 'stack' : 'fixed';
}

interface Parsed {
  title?: string;
  aslr: boolean;
  regions: Region[];
}

function parse(source: string): Parsed {
  const out: Parsed = { aslr: false, regions: [] };
  const marks: Mark[] = [];
  stripAnsi(source)
    .split(/\r?\n/)
    .forEach((raw, index) => {
      const line = index + 1;
      const text = raw.trim();
      if (!text || text.startsWith('//')) return;

      const directive = DIRECTIVE.exec(text);
      const key = directive?.[1].toLowerCase();
      if (key === 'title') {
        out.title = directive![2];
        return;
      }
      if (key === 'aslr') {
        if (!/^(?:on|off)$/i.test(directive![2])) throw new BlockError(line, 'aslr ใส่ได้แค่ on หรือ off');
        out.aslr = directive![2].toLowerCase() === 'on';
        return;
      }
      if (key === 'mark') {
        const mark = /^(0x[0-9a-f]+)\s*=\s*(.+)$/i.exec(directive![2]);
        if (!mark) throw new BlockError(line, 'เขียน mark เป็น `mark: 0x401136 = win`');
        const { text: label, color } = takeColor(mark[2]);
        marks.push({ line, address: BigInt(mark[1]), label, color });
        return;
      }

      // pwndbg points at a region with `►`; other tools draw tree arrows in front.
      const row = text.replace(/^[►▶→├─│*]+\s*/, '');
      const bar = row.indexOf('|');
      const columns = ADDRESSES.exec(bar === -1 ? row : row.slice(0, bar));
      if (!columns && SKIPPED.test(row)) return;
      if (!columns) throw new BlockError(line, 'อ่านบรรทัดนี้ไม่ออก เขียน region เป็น `0x400000-0x401000 r-x ชื่อ`');
      const start = address(columns[1] ?? columns[3]);
      const end = address(columns[2] ?? columns[4]);
      if (end <= start) throw new BlockError(line, 'address จบของ region ต้องมากกว่า address เริ่ม');
      const note = takeColor(bar === -1 ? '' : row.slice(bar + 1).trim());
      out.regions.push({ line, start, end, ...describe(columns[5]), note: note.text, color: note.color, marks: [] });
    });

  if (!out.regions.length) throw new BlockError(0, 'ยังไม่มี region วาง output ของ `vmmap` หรือเขียน `0x400000-0x401000 r-x ชื่อ`');
  for (const mark of marks) {
    const region = out.regions.find((candidate) => mark.address >= candidate.start && mark.address < candidate.end);
    if (!region) throw new BlockError(mark.line, `${hex(mark.address)} ไม่อยู่ใน region ไหนเลย ตรวจ address ของ mark อีกครั้ง`);
    region.marks.push(mark);
  }
  return out;
}

/** Consecutive regions of one file belong together. Unnamed ones do only when they touch. */
function groupsOf(regions: Region[]): Group[] {
  const groups: Group[] = [];
  for (const region of regions) {
    const last = groups.at(-1);
    if (last?.name === region.name && (region.name !== '' || last.regions.at(-1)!.end === region.start)) last.regions.push(region);
    else groups.push({ name: region.name, kind: kindOf(region.name), regions: [region] });
  }
  return groups;
}

// Neighbouring labels are set apart by CSS gaps; the spaces between them are for whoever reads the
// text instead: a screen reader, the page search, a copied line.
function pin(mark: Mark, group: Group): Hast {
  // The offset from where the file was loaded is what survives ASLR, so it is spelled out.
  const offset = `${shortName(group.name) || 'base'} + ${hex(mark.address - group.regions[0].start)}`;
  return h(
    'span',
    { className: ['vm-mark'], ...(mark.color && { dataColor: mark.color }) },
    h(
      'span',
      { className: ['vm-mark-at'] },
      h('span', { className: ['vm-mark-name'] }, mark.label),
      ' ',
      h('span', { className: ['vm-addr'], dataAddr: hex(mark.address) }, hex(mark.address)),
    ),
    ' ',
    h('span', { className: ['vm-offset'] }, offset),
  );
}

function row(region: Region, group: Group, moves: Moves | undefined): Hast {
  const size = region.end - region.start;
  const writableCode = region.perms.includes('w') && region.perms.includes('x');
  // One step per doubling, from a single page up to 4 GB: a big region is taller, never huge.
  const grow = Math.min(20, Math.max(0, Math.log2(Number(size) / 0x1000)));
  return h(
    'div',
    {
      className: ['vm-region'],
      style: `--vm-grow:${grow.toFixed(1)}`,
      ...(region.color && { dataColor: region.color }),
      ...(writableCode && { dataWx: '' }),
      ...(moves && { dataMoves: moves, dataStart: hex(region.start), dataEnd: hex(region.end) }),
    },
    h(
      'span',
      { className: ['vm-perms'] },
      [...'rwx'].map((letter, index) =>
        region.perms[index] === letter ? letter : h('span', { className: ['vm-off'] }, region.perms ? '-' : '?'),
      ),
    ),
    ' ',
    h('span', { className: ['vm-start'] }, h('span', { className: ['vm-addr'], dataAddr: hex(region.start) }, hex(region.start))),
    h('span', { className: ['vm-dash'] }, ' - '),
    h('span', { className: ['vm-end'] }, h('span', { className: ['vm-addr'], dataAddr: hex(region.end) }, hex(region.end))),
    ' ',
    h('span', { className: ['vm-size'] }, humanSize(size)),
    (writableCode || region.note) && [
      ' ',
      h(
        'span',
        { className: ['vm-note'] },
        writableCode && [h('span', { className: ['vm-flag'] }, 'เขียนและรันได้'), ' '],
        region.note && h('span', {}, inline(region.note)),
      ),
    ],
    region.marks.flatMap((mark) => [' ', pin(mark, group)]),
  );
}

export function render(source: string, meta: Meta): Hast {
  const { title, aslr, regions } = parse(source);
  const groups = groupsOf(regions);
  const body: Hast[] = [];
  let before: { end: bigint; moves: Moves } | undefined;
  for (const group of groups) {
    const gap = before ? group.regions[0].start - before.end : 0n;
    // With ASLR a hole can open between groups that touch now, so its place is kept in the page.
    if (before && (gap > 0n || aslr)) {
      const size = h('span', { dataVmGap: '' }, gap > 0n ? humanSize(gap) : '');
      body.push(h('div', { className: ['vm-gap'], hidden: gap <= 0n }, 'ว่าง ', size));
    }
    const rows: Hast[] = [];
    for (const region of group.regions) {
      before = { end: region.end, moves: movesOf(group.kind, region, before) };
      rows.push(row(region, group, aslr ? before.moves : undefined));
    }
    body.push(
      h(
        'section',
        { className: ['vm-group'], dataHue: HUES[group.kind] },
        // The full path is a tooltip; a mapping without a file says so instead of leaving a blank.
        h(
          'div',
          { className: ['vm-name'] },
          group.name
            ? h('span', { className: ['blk-pill'], ...(group.name !== shortName(group.name) && { title: group.name }) }, shortName(group.name))
            : 'ไม่มีชื่อ',
        ),
        h('div', { className: ['vm-regions'] }, rows),
      ),
    );
  }
  const actions = aslr
    ? [
        h('button', { type: 'button', className: ['blk-btn', 'blk-btn-text', 'blk-btn-undo'], dataVmReset: '', disabled: true }, 'กลับค่าเดิม'),
        h('button', { type: 'button', className: ['blk-btn', 'blk-btn-primary'], dataVmRoll: '' }, 'รันใหม่'),
      ]
    : [];
  return card({ kind: 'vmmap', title: meta.title ?? title ?? 'แผนที่ memory', actions }, h('div', { className: ['vm-map'] }, body));
}

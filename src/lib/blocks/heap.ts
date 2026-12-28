import { BlockError, COLORS, card, h, inline, own, scrollable } from './shared.ts';
import type { Child, Hast, Meta } from './shared.ts';

/**
 * ```heap: heap memory the way `x/gx` and pwndbg's `vis_heap_chunks` show it. One continuous strip,
 * a row per 16 bytes with its two 8-byte cells side by side, each chunk a tinted segment of it; and
 * beside it an inspector that explains one cell at a time the way the allocator reads it, down to the bits.
 *
 *   ```heap
 *   id: fake                                 optional: `[text](#fake:2)` in the article opens step 2
 *   title: ก่อนและหลัง free(6)                optional heading; else title="…" of the fence
 *   caption: ข้อความใต้ภาพ                    optional: the text under the first picture
 *   allocator: glibc 2.35                    optional: glibc [version] (the default), slub or nt
 *   size: 0x100                              slub: the object size of the cache (required there)
 *   offset: 0x0                              slub: where the freelist pointer sits in a free object
 *   random: 0x…                              slub: the cache's `random` (CONFIG_SLAB_FREELIST_HARDENED)
 *   encoding: 0x…                            nt: the qword of _HEAP.Encoding XORed onto a header
 *   code: above                              link the code block right above: steps light up its lines
 *   line: 4                                  the code line(s) of the first picture (3-5 and 3, 7 work too)
 *   focus: 0x55555555bab8                    the cell the inspector opens on (`none`: on no cell)
 *
 *   0x55555555b990 | 0x0 | 0x101             a row: address | cell +0x0 | cell +0x8 [| note]
 *   0x55555555b9a0 | 0x0 #gold | 0x111 #red  a colour after a cell paints that cell; `?` is a cell not known
 *   0x55555555bab0 | 0x5858585858585858 #B   the name of a chunk after a cell: written through B, past its end
 *   ...                                      rows left out (drawn wherever two rows are not neighbours anyway)
 *   chunk A @ 0x55555555b990: used | index 4 a chunk: name @ address: state [size 0xN] [| note]
 *   --- `free(6)` รวม F กับ C                 a new step: what follows changes the picture before it
 *   line: 5                                  the code line(s) of this step, and of the next ones until another `line:`
 *   focus: 0x55555555b9a8                    the cell this step opens on; not kept for the next step
 *   0x55555555b9a0 | 0x0 | 0x611             a row again replaces that row, a new address adds one
 *   chunk F: unsorted                        a chunk again by its name: a new state at the same place
 *   chunk C: gone                            and this one is no longer there
 *   ```
 *
 * Lines pasted from gdb's `x/8gx` and from `vis_heap_chunks` are rows as they are: the ASCII column
 * is dropped, a `<-- tcachebins[0x20][0/2]` becomes the note, a line with a prompt is skipped.
 *
 * A row written again keeps the colours of its cells (`#none` takes one off) and loses its note
 * and its `#NAME` marks unless they are written again. `chunk NAME: state` keeps the address, a written size and the note;
 * `chunk NAME @ address: state` is a chunk written anew. `object` reads like `chunk`.
 *
 * Without `focus:` a step opens on the first cell it changed that has a field label, else on the
 * first cell it changed, else on the first header of the picture.
 *
 * What a cell means is the allocator's business: `PROFILES` below has one object for each, and the
 * parser and the drawing know nothing else about glibc, the NT heap or SLUB. A profile explains a
 * cell as data (`Anatomy`: bits, flags, arithmetic, sentences), never as markup.
 *
 * The page holds the first picture and the inspector of its focus cell, so it reads without a
 * script. <pwn-heap> (src/scripts/heap.ts) reads the block's text again, from `data-source`, and
 * draws the other steps and every other cell's inspector with the functions exported here; this
 * module therefore stays free of node, of the DOM and of work at load time.
 */

/** The most pictures one block may hold, the first one included. */
export const MAX_STEPS = 12;
/** What the inspector says when a step opens on no cell. */
export const HINT = 'ชี้หรือแตะที่ช่องเพื่อดูว่ามันคืออะไร';
/** No code block is longer than this; it keeps a typo such as `line: 1-99999999` from filling memory. */
const MAX_LINE = 9999;

/** What a cell holds; undefined for `?`, and for a cell whose row is not in the picture. */
type Value = bigint | undefined;

interface Row {
  line: number;
  at: bigint;
  values: [Value, Value];
  /** As written, `none` included; in a picture, the colour each cell has by then. */
  colors: [string | undefined, string | undefined];
  /** `#NAME` after a cell: its bytes were written through that chunk, past its end. */
  spills: [string | undefined, string | undefined];
  note: string;
}
interface Chunk {
  line: number;
  name: string;
  at: bigint;
  /** As written; a key of the allocator's `states`. */
  state: string;
  /** Only a size the author wrote. */
  size?: bigint;
  note: string;
}

/* ---------------------------------------------------------------------------
 * Allocators. A profile reads its own keys and answers, for one chunk, how large it is, which
 * cells are its own and what those cells mean.
 * ------------------------------------------------------------------------ */

/** `used` owns the cell after its last one; `fake` is free and not real; `top` is the wilderness. */
type Kind = 'used' | 'free' | 'fake' | 'top';

interface State {
  kind: Kind;
  /** What the strip of a chunk calls it, when that is not the word the author writes. */
  shown?: string;
  /** Why this allocator cannot have a chunk in this state. */
  refuse?: string;
}

/** One line of arithmetic with the real numbers: `expr = result`, and the chunk that starts at the result. */
export interface Sum {
  label?: string;
  expr: string;
  result: string;
  chunk?: string;
}
/** How an allocator reads a cell, a part at a time. The inspector draws each kind its own way. */
export type Anatomy =
  /** A sentence; `code` is read. */
  | { kind: 'say'; text: string }
  | { kind: 'sum'; lines: Sum[] }
  /** One byte opened into its bits. `spans` name them from bit 7 down; a span of one bit that is a flag says so. */
  | { kind: 'bits'; byte: number; spans: { from: number; to: number; name: string; flag?: boolean }[] }
  /** A row for each flag: what it is called, what it is, and what that value means. `quiet` for one that is as usual. */
  | { kind: 'flags'; rows: { letter: string; name: string; value: number; text: string; quiet?: boolean }[] }
  /** A value as its bytes in memory, cut into the fields of a structure. */
  | { kind: 'split'; value: bigint; fields: { bytes: number; name: string; raw: string; text?: string }[] };

/** What one chunk says about one cell. */
export interface Field {
  at: bigint;
  label: string;
  /** `prev`: the first cell of a header row; `head`: the header proper; `data`: a field in the data of a free chunk. */
  role: 'prev' | 'head' | 'data';
  /** The label says what the cell would be, not what it is: `prev_size` while PREV_INUSE is set. */
  dim?: boolean;
  /** What cannot be read off the hex at a glance: a flag, set or clear (`on`); or one of two words, the second one not `on`. */
  pills?: { text: string; on: boolean; flag?: boolean }[];
  /** The pointer the field holds, decoded, and whether it names a chunk by its header or by its data. */
  pointer?: bigint;
  to?: 'chunk' | 'data';
  /** A header: where, by what the cell holds, the next chunk starts. */
  next?: bigint;
  /** A size that leads back: where the chunk before this one starts. */
  back?: bigint;
  anatomy?: Anatomy[];
}

/** The picture a chunk is in, as much of it as an allocator may ask about. */
interface Env {
  value(at: bigint): Value;
  /** The name of the chunk declared at an address. */
  named(at: bigint): string | undefined;
}

interface Allocator {
  /** The small label in the title bar. */
  badge: string;
  /** What this allocator calls a chunk, for the sentences of the inspector. */
  noun: string;
  /** What the address of a chunk must be a multiple of. */
  align: bigint;
  /** From the address of a chunk to its data: a pointer to either one names the chunk. */
  data: bigint;
  states: Record<string, State>;
  /** The size of a chunk in bytes, or, in Thai, why there is none to be had. */
  size(chunk: Chunk, env: Env): bigint | string;
  /** The cells `from` up to `to` are the chunk's own, and `tail` is one more it uses beyond them. */
  extent(chunk: Chunk, size: bigint): { from: bigint; to: bigint; tail?: bigint };
  fields(chunk: Chunk, size: bigint, env: Env): Field[];
}

interface Written {
  line: number;
  text: string;
}
interface Profile {
  /** The name, then what else `allocator:` may call it. */
  names: string[];
  /** The keys only this allocator reads. */
  keys: string[];
  /** `words` are what follows the name on the `allocator:` line, `line` is that line. */
  open(words: string[], line: number, key: (name: string) => Written | undefined): Allocator;
}

const WORD = 0xffffffffffffffffn;
const hex = (value: bigint) => `0x${value.toString(16)}`;
const rowOf = (at: bigint) => at & ~0xfn;
const byteOf = (value: bigint | number) => value.toString(16).padStart(2, '0');

/** `0x1f`, sixteen bare hex digits as a debugger prints them, or a decimal number. */
function numberOf(text: string): bigint | undefined {
  if (/^0x[0-9a-f]+$/i.test(text)) return BigInt(text);
  if (/^[0-9a-f]{16}$/i.test(text)) return BigInt(`0x${text}`);
  return /^\d+$/.test(text) ? BigInt(text) : undefined;
}

/** The number a key holds. */
function keyNumber(name: string, written: Written, example: string) {
  const value = numberOf(written.text);
  if (value === undefined || value > WORD) throw new BlockError(written.line, `${name}: ต้องเป็นตัวเลขไม่เกิน 8 byte เช่น ${name}: ${example}`);
  return value;
}

/** For an allocator that has one behaviour: its name is all the `allocator:` line may hold. */
function alone(name: string, words: string[], line: number) {
  if (words.length) throw new BlockError(line, `หลัง ${name} ไม่ต้องใส่อะไรต่อ เขียนแค่ allocator: ${name}`);
}

/** A 64-bit value with its bytes in the opposite order. */
function swap(value: bigint) {
  let out = 0n;
  for (let byte = 0n; byte < 8n; byte++) out = (out << 8n) | ((value >> (8n * byte)) & 0xffn);
  return out;
}

/**
 * glibc and the NT heap keep a 16-byte header in front of the data, and lend its first cell to the
 * chunk before it: a chunk at C is the cells C+8 up to C+size, and one in use also has the cell at
 * C+size, the last 8 bytes it may write.
 */
const headed = {
  align: 0x10n,
  data: 0x10n,
  extent: (kind: Kind, at: bigint, size: bigint) => ({ from: at + 8n, to: at + size, tail: kind === 'used' ? at + size : undefined }),
  /** A size the author wrote, or the one the header gives; it has to be one a chunk can have. `hint` is what else may be wrong when it is not. */
  size(chunk: Chunk, read: bigint | undefined, cell: string, hint = ''): bigint | string {
    const size = chunk.size ?? read;
    const example = `chunk ${chunk.name} @ ${hex(chunk.at)}: ${chunk.state} size 0x100`;
    if (size === undefined) {
      return `ไม่รู้ขนาดของ chunk ${chunk.name} เพราะแถว ${hex(chunk.at)} ไม่อยู่ในภาพ หรือช่อง ${cell} เป็น ? เพิ่มแถวนั้น หรือเขียน size 0xN หลังสถานะ เช่น ${example}`;
    }
    if (size < 0x20n || size % 0x10n) {
      return `ขนาดของ chunk ${chunk.name} คือ ${hex(size)} แต่ต้องหารด้วย 0x10 ลงตัวและไม่ต่ำกว่า 0x20 แก้ช่อง ${cell} ของแถว ${hex(chunk.at)}${hint} หรือเขียน size 0xN หลังสถานะ เช่น ${example}`;
    }
    return size;
  },
};

/** The three low bits of a glibc size, and what each says when it is 0 and when it is 1. */
const GLIBC_FLAGS = [
  { letter: 'P', name: 'PREV_INUSE', text: ['chunk ก่อนหน้าว่าง ขนาดของมันอยู่ในช่อง prev_size', 'chunk ก่อนหน้ากำลังถูกใช้งาน ช่อง prev_size ข้าง ๆ เป็น data ของมัน'] },
  { letter: 'M', name: 'IS_MMAPPED', text: ['ไม่ได้มาจาก mmap', 'ได้มาจาก mmap ตรง ๆ'] },
  { letter: 'A', name: 'NON_MAIN_ARENA', text: ['อยู่ใน main arena', 'อยู่ใน arena อื่นที่ไม่ใช่ main arena'] },
];

const GLIBC: Profile = {
  names: ['glibc', 'ptmalloc', 'user'],
  keys: [],
  open(words, line) {
    const version = words[0] === undefined ? undefined : /^(\d+)\.(\d+)$/.exec(words[0]);
    if (version === null || words.length > 1) throw new BlockError(line, 'หลัง glibc ใส่ได้แค่ version เช่น allocator: glibc 2.35');
    // No version is the newest behaviour. Only three things ever changed: tcache (2.26), its key (2.29), safe-linking (2.32).
    const since = (minor: number) => !version || Number(version[1]) > 2 || (Number(version[1]) === 2 && Number(version[2]) >= minor);
    const free: State = { kind: 'free' };
    const early = `tcache มีตั้งแต่ glibc 2.26 แต่ block นี้ตั้งไว้เป็น ${words[0]} ใช้ fast, unsorted, small หรือ large แทน หรือแก้ version ที่ allocator:`;
    /** The fields in the data of a free chunk, from its first cell on. */
    const links: Record<string, string[]> = {
      tcache: since(29) ? ['next', 'key'] : ['next'],
      fast: ['fd'],
      unsorted: ['fd', 'bk'],
      small: ['fd', 'bk'],
      large: ['fd', 'bk', 'fd_nextsize', 'bk_nextsize'],
      fake: ['fd', 'bk'],
    };
    return {
      badge: version ? `glibc ${words[0]}` : 'glibc',
      noun: 'chunk',
      align: headed.align,
      data: headed.data,
      states: {
        used: { kind: 'used' },
        tcache: since(26) ? free : { kind: 'free', refuse: early },
        fast: free,
        unsorted: free,
        small: free,
        large: free,
        fake: { kind: 'fake' },
        top: { kind: 'top', shown: 'top chunk' },
      },
      size(chunk, env) {
        const head = env.value(chunk.at + 8n);
        return headed.size(chunk, head === undefined ? undefined : head & ~7n, 'size');
      },
      extent(chunk, size) {
        return headed.extent(this.states[chunk.state].kind, chunk.at, size);
      },
      fields({ at, state }, size, env) {
        const head = env.value(at + 8n);
        const before = env.value(at);
        /** PREV_INUSE is clear: the chunk before this one is free, and the cell at `at` is its size. */
        const merges = head !== undefined && !(head & 1n);
        const previous: Field = { at, label: 'prev_size', role: 'prev', dim: !merges };
        if (merges) {
          previous.anatomy = [{ kind: 'say', text: '`P` ของช่อง `size` ข้าง ๆ เป็น 0 ช่องนี้จึงเก็บขนาดของ chunk ก่อนหน้า' }];
          if (before !== undefined) {
            previous.back = BigInt.asUintN(64, at - before);
            previous.anatomy.push({
              kind: 'sum',
              lines: [{ label: 'chunk ก่อนหน้าเริ่มที่', expr: `${hex(at)} - ${hex(before)}`, result: hex(previous.back), chunk: env.named(previous.back) }],
            });
          }
        } else if (head !== undefined) {
          previous.anatomy = [{ kind: 'say', text: '`P` ของช่อง `size` ข้าง ๆ เป็น 1 ช่องนี้จึงไม่ถูกใช้เป็น `prev_size` 8 byte นี้เป็นท้าย data ของ chunk ก่อนหน้า' }];
        }

        const header: Field = { at: at + 8n, label: 'size', role: 'head' };
        if (head !== undefined) {
          const real = head & ~7n;
          const top = this.states[state].kind === 'top';
          const next = BigInt.asUintN(64, at + real);
          // A size the author wrote that the cell does not hold: the header was overwritten, and its low bits are no flags.
          if (real === size) header.pills = GLIBC_FLAGS.flatMap(({ letter }, bit) => (bit === 0 || head & (1n << BigInt(bit)) ? [{ text: letter, on: Boolean(head & (1n << BigInt(bit))), flag: true }] : []));
          if (!top) header.next = next;
          header.anatomy = [
            {
              kind: 'bits',
              byte: Number(head & 0xffn),
              spans: [{ from: 7, to: 3, name: 'ส่วนของขนาด' }, ...[...GLIBC_FLAGS].reverse().map(({ letter }, nth) => ({ from: 2 - nth, to: 2 - nth, name: letter, flag: true }))],
            },
            {
              kind: 'flags',
              rows: GLIBC_FLAGS.map(({ letter, name, text }, bit) => {
                const value = head & (1n << BigInt(bit)) ? 1 : 0;
                return { letter, name, value, text: text[value], quiet: bit > 0 && !value };
              }),
            },
            {
              kind: 'sum',
              lines: [
                { label: 'ขนาดจริง', expr: `${hex(head)} & ~7`, result: hex(real) },
                ...(top ? [] : [{ label: 'chunk ถัดไปเริ่มที่', expr: `${hex(at)} + ${hex(real)}`, result: hex(next), chunk: env.named(next) }]),
              ],
            },
            ...(top ? [{ kind: 'say' as const, text: 'นี่คือ top chunk พื้นที่ที่เหลือของ heap ซึ่ง `malloc` ตัดออกไปใช้' }] : []),
          ];
        }

        const out = [previous, header];
        (own(links, state) ?? []).forEach((label, nth) => {
          const cell = at + 0x10n + 8n * BigInt(nth);
          if (label === 'key') {
            const text = '`key` ของ tcache: `free` เขียนค่านี้ไว้ ถ้า `free` chunk เดิมอีกครั้งแล้วยังเจอค่านี้ glibc จะรู้ว่าเป็น double free';
            return void out.push({ at: cell, label, role: 'data', anatomy: [{ kind: 'say', text }] });
          }
          const value = env.value(cell);
          // A singly linked list keeps its pointer mangled with the address it is stored at.
          const safe = (label === 'next' || state === 'fast') && since(32);
          const pointer = value !== undefined && safe ? value ^ (cell >> 12n) : value;
          out.push({
            at: cell,
            label,
            role: 'data',
            pointer,
            // tcache hands out pointers to data; every bin links chunks by their headers.
            to: label === 'next' ? 'data' : 'chunk',
            anatomy:
              safe && value !== undefined
                ? [
                    { kind: 'say', text: 'safe-linking: ค่าที่เก็บคือ pointer ที่ XOR กับ address ของช่องนี้เลื่อนขวา 12 bit' },
                    { kind: 'sum', lines: [{ expr: `${hex(value)} ^ (${hex(cell)} >> 12)`, result: hex(pointer!) }] },
                  ]
                : undefined,
          });
        });
        return out;
      },
    };
  },
};

const NT: Profile = {
  names: ['nt', 'windows', 'ntheap'],
  keys: ['encoding'],
  open(words, line, key) {
    alone('nt', words, line);
    const written = key('encoding');
    // Without it the dump is taken as decoded already.
    const encoding = written ? keyNumber('encoding', written, '0xeccb8037ff89') : 0n;
    /** A `_HEAP_ENTRY` as its fields: the bytes of the cell, little endian, with the encoding taken off. */
    const entry = (value: bigint) => {
      const plain = value ^ encoding;
      return {
        plain,
        size: plain & 0xffffn,
        flags: (plain >> 16n) & 0xffn,
        tag: (plain >> 24n) & 0xffn,
        previous: (plain >> 32n) & 0xffffn,
        segment: (plain >> 48n) & 0xffn,
        unused: plain >> 56n,
      };
    };
    const word = (value: bigint) => `0x${value.toString(16).padStart(4, '0')}`;
    const byte = (value: bigint) => `0x${byteOf(value)}`;
    return {
      badge: 'nt',
      noun: 'block',
      align: headed.align,
      data: headed.data,
      states: { busy: { kind: 'used' }, used: { kind: 'used', shown: 'busy' }, free: { kind: 'free' }, fake: { kind: 'fake' } },
      size(chunk, env) {
        const head = env.value(chunk.at + 8n);
        return headed.size(chunk, head === undefined ? undefined : entry(head).size * 0x10n, '_HEAP_ENTRY', ' หรือใส่ encoding: ถ้า dump ยังไม่ได้ถอด');
      },
      extent(chunk, size) {
        return headed.extent(this.states[chunk.state].kind, chunk.at, size);
      },
      fields({ at, state }, size, env) {
        const head = env.value(at + 8n);
        const header: Field = { at: at + 8n, label: '_HEAP_ENTRY', role: 'head' };
        if (head !== undefined) {
          const read = entry(head);
          const busy = read.flags & 1n ? 'busy' : 'free';
          // As in glibc: an entry that does not decode to the size the author wrote is an overwritten one.
          if (read.size * 0x10n === size) header.pills = [{ text: busy, on: busy === 'busy' }];
          header.next = at + read.size * 0x10n;
          header.anatomy = [
            ...(encoding
              ? [
                  { kind: 'say' as const, text: 'header ถูก XOR กับ `Encoding` ของ heap ไว้ ต้อง XOR กลับก่อนอ่าน' },
                  { kind: 'sum' as const, lines: [{ expr: `${hex(head)} ^ ${hex(encoding)}`, result: hex(read.plain) }] },
                ]
              : []),
            {
              kind: 'split',
              value: read.plain,
              fields: [
                { bytes: 2, name: 'Size', raw: word(read.size), text: `× 0x10 = ${hex(read.size * 0x10n)} byte` },
                { bytes: 1, name: 'Flags', raw: byte(read.flags), text: `bit 0 = ${read.flags & 1n} คือ ${busy}` },
                { bytes: 1, name: 'SmallTagIndex', raw: byte(read.tag) },
                { bytes: 2, name: 'PreviousSize', raw: word(read.previous), text: `× 0x10 = ${hex(read.previous * 0x10n)} byte` },
                { bytes: 1, name: 'SegmentOffset', raw: byte(read.segment) },
                { bytes: 1, name: 'UnusedBytes', raw: byte(read.unused) },
              ],
            },
            { kind: 'sum', lines: [{ label: 'block ถัดไปเริ่มที่', expr: `${hex(at)} + ${hex(read.size * 0x10n)}`, result: hex(header.next), chunk: env.named(header.next) }] },
          ];
        }
        const out: Field[] = [
          // The NT heap has no footer: this cell is never metadata, whatever the block before it is.
          {
            at,
            label: 'prev data',
            role: 'prev',
            dim: true,
            anatomy: [{ kind: 'say', text: 'NT heap ไม่มี footer 8 byte นี้ (`PreviousBlockPrivateData`) เป็น data ของ block ก่อนหน้าเมื่อ block นั้น busy' }],
          },
          header,
        ];
        if (this.states[state].kind !== 'used') {
          // The list entry of a free block lies in its data, and its links name the data of the next one.
          ['Flink', 'Blink'].forEach((label, nth) => {
            const cell = at + 0x10n + 8n * BigInt(nth);
            out.push({ at: cell, label, role: 'data', pointer: env.value(cell), to: 'data' });
          });
        }
        return out;
      },
    };
  },
};

const SLUB: Profile = {
  names: ['slub', 'kernel', 'slab'],
  keys: ['size', 'offset', 'random'],
  open(words, line, key) {
    alone('slub', words, line);
    const [sized, placed, mixed] = [key('size'), key('offset'), key('random')];
    if (!sized) throw new BlockError(line, 'slub ต้องรู้ขนาด object ของ cache เพิ่มบรรทัดเช่น size: 0x100');
    const size = keyNumber('size', sized, '0x100');
    if (!size || size % 8n) throw new BlockError(sized.line, 'size: ต้องเป็นขนาด object ที่หารด้วย 8 ลงตัวและมากกว่า 0 เช่น size: 0x100');
    const offset = placed ? keyNumber('offset', placed, '0x0') : 0n;
    if (offset % 8n || offset >= size) {
      throw new BlockError(placed!.line, `offset: ต้องหารด้วย 8 ลงตัวและน้อยกว่า size: ของ cache (${hex(size)}) เช่น offset: 0x0`);
    }
    const random = mixed && keyNumber('random', mixed, '0x9f3c1a5be2d47a06');
    const free: State = { kind: 'free' };
    return {
      badge: `slub ${hex(size)}`,
      noun: 'object',
      align: 8n,
      data: 0n,
      states: { used: { kind: 'used' }, free, fake: { kind: 'fake' } },
      // A cache has one size; an object cannot have its own.
      size: (chunk) => (chunk.size === undefined ? size : `object ของ slub มีขนาดตาม size: ของ cache (${hex(size)}) ลบ size ${hex(chunk.size)} หลังสถานะของ ${chunk.name} ออก`),
      // No header: an object is its own cells and nothing else, so it may start or end in the middle of a row.
      extent: (chunk, bytes) => ({ from: chunk.at, to: chunk.at + bytes }),
      fields({ at, state }, _size, env) {
        if (this.states[state].kind === 'used') return [];
        const cell = at + offset;
        const value = env.value(cell);
        const field: Field = { at: cell, label: 'next', role: 'data', pointer: value, to: 'data' };
        // CONFIG_SLAB_FREELIST_HARDENED: the pointer is XORed with the cache's secret and with where it is stored, byte-swapped.
        if (value !== undefined && random !== undefined) {
          const swapped = swap(cell);
          field.pointer = value ^ random ^ swapped;
          field.anatomy = [
            { kind: 'say', text: 'freelist ถูก harden ไว้: ค่าที่เก็บคือ pointer ที่ XOR กับ `random` ของ cache และกับ address ของช่องนี้ที่กลับลำดับ byte' },
            {
              kind: 'sum',
              lines: [
                { expr: `bswap64(${hex(cell)})`, result: hex(swapped) },
                { expr: `${hex(value)} ^ ${hex(random)} ^ ${hex(swapped)}`, result: hex(field.pointer) },
              ],
            },
          ];
        }
        return [field];
      },
    };
  },
};

/** Every allocator the block can read. A new one is one more object here. */
const PROFILES = [GLIBC, SLUB, NT];

/* ---------------------------------------------------------------------------
 * Reading the text
 * ------------------------------------------------------------------------ */

/** The keys of every allocator, written before the first `---`; and the ones a step may have of its own. */
const COMMON = ['title', 'caption', 'id', 'allocator', 'code'];
const STEPPED = ['line', 'focus'];
const KEY = /^([a-z]+)\s*:\s*(.*)$/i;
/** What a paste brings along: the line the command was typed on. */
const NOISE = /^(?:(?:pwndbg|gef)>|gef➤|\(gdb\)|\$(?:\s|$))/i;
const STEP = /^-{3,}\s*(.*)$/;
const GAP = /^(?:\.{3}|…|⋮)/;
const CHUNK = /^(?:chunk|object)(?=[\s:@]|$)\s*(.*)$/i;
const NAME = /^[\p{L}\p{M}\p{N}_.-]+$/u;
/** What a row starts with. gdb puts a colon after it, and sometimes a `<symbol+8>` before the colon. */
const ADDRESS = /^(?:0x[0-9a-f]+|[0-9a-f]{16}|\d+)(?=[\s|:]|$)/i;
const DUMPED = /^(?:0x[0-9a-f]+|[0-9a-f]{16})$/i;
const ROW = 'แถวต้องมี address กับสองช่อง เขียนเป็น address | ช่อง +0x0 | ช่อง +0x8 | หมายเหตุ หรือวางบรรทัดจาก x/8gx หรือ vis_heap_chunks ได้เลย';
const CELL = 'เป็นตัวเลข เช่น 0x101 หรือ 257 หรือ ? ถ้ายังไม่รู้ค่า ตามด้วยสีได้ เช่น 0x101 #red และตามด้วย #ชื่อ ของ chunk ที่เขียนล้นมาถึงช่องนี้ได้ เช่น 0x5858585858585858 #B';
const PAINTS = 'สี #red #gold #green #blue #dim (#none เพื่อเอาสีออก)';
const LARGE = 'ใหญ่เกิน 8 byte ช่องหนึ่งเก็บได้ไม่ถึง 2^64';

/**
 * One cell of a row the author wrote: a value, then perhaps a colour and the name of the chunk it
 * was written through. A `#word` that is a colour is the colour, whatever the chunks are called.
 */
function cellOf(text: string, line: number): { value: Value; color?: string; spill?: string } {
  const [word, ...marks] = text.split(/\s+/);
  if (!word || marks.some((mark) => !/^#./.test(mark))) throw new BlockError(line, `ช่อง "${text}" ต้อง${CELL}`);
  let color: string | undefined;
  let spill: string | undefined;
  for (const mark of marks) {
    const paint = mark.slice(1).toLowerCase();
    const painted = paint === 'none' || (COLORS as readonly string[]).includes(paint);
    if (painted ? color !== undefined : spill !== undefined) {
      throw new BlockError(line, `ช่อง "${text}" มี${painted ? 'สี' : 'ชื่อ chunk '}มากกว่าหนึ่ง ใส่ได้อย่างละอัน เช่น 0x5858585858585858 #B #red`);
    }
    if (painted) color = paint;
    else spill = mark.slice(1);
  }
  if (word === '?') return { value: undefined, color, spill };
  const value = numberOf(word);
  if (value === undefined) throw new BlockError(line, `ช่อง "${word}" ต้อง${CELL}`);
  if (value > WORD) throw new BlockError(line, `${word} ${LARGE}`);
  return { value, color, spill };
}

/** A row, written with `|` between its columns or pasted from a debugger; `start` is its address as written. */
function readRow(text: string, start: string, line: number): Row {
  const at = numberOf(start)!;
  if (at > WORD) throw new BlockError(line, `address ${start} ${LARGE}`);
  if (at % 0x10n) {
    throw new BlockError(line, `address ของแถวต้องหารด้วย 0x10 ลงตัว เพราะแถวหนึ่งคือ 16 byte ใช้ ${hex(rowOf(at))} แทน ${hex(at)} แล้วเลื่อนค่าไปไว้ช่อง +0x8`);
  }
  const rest = text.slice(start.length).trim();
  if (rest.startsWith('|')) {
    const [first, second, ...note] = rest
      .slice(1)
      .split('|')
      .map((part) => part.trim());
    if (second === undefined) throw new BlockError(line, ROW);
    const cells = [cellOf(first, line), cellOf(second, line)];
    return { line, at, values: [cells[0].value, cells[1].value], colors: [cells[0].color, cells[1].color], spills: [cells[0].spill, cells[1].spill], note: note.join(' | ') };
  }

  const [, colon, dump] = /^(?:<[^>]*>\s*)?(:?)\s*(.*)$/.exec(rest)!;
  // `<-- tcachebins[0x20][0/2]` is what pwndbg has to say about the row; the ASCII column before it says nothing new.
  const arrow = dump.indexOf('<--');
  const words = (arrow < 0 ? dump : dump.slice(0, arrow)).split(/\s+/).filter(Boolean);
  const values = words.slice(0, 2).map((word) => (DUMPED.test(word) ? BigInt(/^0x/i.test(word) ? word : `0x${word}`) : undefined));
  // `x/3gx` ends in a line with one value. Nothing but gdb's own format, with its colon, may leave the second cell open.
  if (values[0] === undefined || (values[1] === undefined && !(colon && words.length === 1))) throw new BlockError(line, ROW);
  if (colon && words.length > 2) throw new BlockError(line, 'บรรทัดนี้มีมากกว่าสองค่า แถวหนึ่งคือสองช่อง ช่องละ 8 byte ให้ dump ด้วย x/8gx');
  const large = values.findIndex((value) => value !== undefined && value > WORD);
  if (large >= 0) throw new BlockError(line, `${words[large]} ${LARGE}`);
  return { line, at, values: [values[0], values[1]], colors: [undefined, undefined], spills: [undefined, undefined], note: arrow < 0 ? '' : dump.slice(arrow + 3).trim() };
}

/** A line about a chunk, before anything is known of the chunks there are. */
interface ChunkLine {
  line: number;
  name: string;
  /** Without one the line is about a chunk that is there already. */
  at?: bigint;
  state: string;
  size?: bigint;
  /** undefined when the line has no `|`. */
  note?: string;
}

const CHUNK_FORM = 'เขียนเป็น chunk ชื่อ @ address: สถานะ เช่น chunk A @ 0x55555555b990: used | หมายเหตุ';

function readChunk(rest: string, line: number): ChunkLine {
  const colon = rest.indexOf(':');
  if (colon < 0) throw new BlockError(line, `บรรทัด chunk ยังไม่มี : กับสถานะ ${CHUNK_FORM}`);
  const [name, where, ...extra] = rest
    .slice(0, colon)
    .split('@')
    .map((part) => part.trim());
  if (!name || extra.length || where === '') throw new BlockError(line, `อ่านชื่อกับ address ของ chunk ไม่ออก ${CHUNK_FORM}`);
  if (!NAME.test(name)) throw new BlockError(line, `ชื่อ chunk "${name}" ใช้ได้แค่ตัวอักษร ตัวเลข _ - และ . ห้ามเว้นวรรค เช่น chunk A หรือ chunk fake_1`);
  const at = where === undefined ? undefined : numberOf(where);
  if (where !== undefined && (at === undefined || at > WORD)) throw new BlockError(line, `address ของ chunk ${name} ต้องเป็นตัวเลขไม่เกิน 8 byte เช่น chunk ${name} @ 0x55555555b990: used`);

  const tail = rest.slice(colon + 1);
  const bar = tail.indexOf('|');
  const [state, ...more] = (bar < 0 ? tail : tail.slice(0, bar)).trim().split(/\s+/);
  if (!state) throw new BlockError(line, `chunk ${name} ยังไม่มีสถานะหลัง : เช่น chunk ${name}: used`);
  let size: bigint | undefined;
  if (more.length) {
    size = more.length === 2 && more[0].toLowerCase() === 'size' ? numberOf(more[1]) : undefined;
    if (size === undefined || size > WORD) throw new BlockError(line, `หลังสถานะใส่ได้แค่ size 0xN เช่น chunk ${name}: ${state} size 0x100 ส่วนหมายเหตุให้คั่นด้วย |`);
  }
  return { line, name, at, state: state.toLowerCase(), size, note: bar < 0 ? undefined : tail.slice(bar + 1).trim() };
}

/** "3", "3-5" and "3, 7" as a list of line numbers; "none" is the empty list. The same words ```memory reads. */
function lineNumbers(text: string, line: number) {
  if (/^none$/i.test(text.trim())) return [];
  return text.split(',').flatMap((part) => {
    const range = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
    if (!range) throw new BlockError(line, 'line: ใส่เลขบรรทัด เช่น 5, 3-6 หรือ none');
    const from = Number(range[1]);
    const to = Number(range[2] ?? range[1]);
    if (from > MAX_LINE || to > MAX_LINE) throw new BlockError(line, `line: ใส่เลขบรรทัดได้ไม่เกิน ${MAX_LINE}`);
    return Array.from({ length: Math.max(0, to - from) + 1 }, (_, nth) => from + nth);
  });
}

/** One chunk of a picture, measured by its allocator. */
export interface Part {
  chunk: Chunk;
  /** Its colour (`data-hue`); a name keeps its hue through every step. */
  hue: string;
  kind: Kind;
  /** The state as the strip writes it. */
  state: string;
  size: bigint;
  from: bigint;
  to: bigint;
  tail?: bigint;
  fields: Field[];
}
export interface Picture {
  caption: string;
  /** In the order of their addresses. */
  rows: Row[];
  parts: Part[];
  /** The addresses of the cells whose value this step changed. */
  changed: Set<bigint>;
  /** 1-based lines of the linked code block that this picture is about. */
  lines: number[];
  /** The cell the inspector opens on; none when the author wrote `focus: none`. */
  focus?: bigint;
}
export interface Heap {
  title?: string;
  id?: string;
  /** The allocator by its first name: glibc, slub or nt. */
  name: string;
  badge: string;
  /** What the allocator calls a chunk. */
  noun: string;
  /** From the address of a chunk to its data. */
  data: bigint;
  /** The line `code: above` is written on, when the block is linked to the code above it. */
  code?: number;
  /** The hue of every name, of chunks that are gone too: a `#NAME` mark outlives its chunk. */
  hues: Map<string, string>;
  pictures: Picture[];
}

/** The colours of the chunks, by the order their names appear in (src/styles/blocks/base.css). */
const HUES = ['teal', 'terracotta', 'lavender', 'ochre', 'slate'];

/** The text of a block as its pictures, one for each step, every chunk measured. */
export function parse(source: string): Heap {
  const keys = new Map<string, Written>();
  const steps: { caption: string; rows: Row[]; chunks: ChunkLine[]; keys: Map<string, Written> }[] = [{ caption: '', rows: [], chunks: [], keys: new Map() }];
  const known = [...COMMON, ...STEPPED, ...PROFILES.flatMap((profile) => profile.keys)];

  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (!text || NOISE.test(text)) continue;
    const step = steps.at(-1)!;

    const next = STEP.exec(text);
    if (next) {
      if (steps.length === MAX_STEPS) {
        throw new BlockError(line, `block หนึ่งมีได้ไม่เกิน ${MAX_STEPS} ขั้น นับภาพแรกด้วย ลบ --- ออกบ้าง หรือแยกเป็นสอง block`);
      }
      steps.push({ caption: next[1], rows: [], chunks: [], keys: new Map() });
      continue;
    }
    if (GAP.test(text)) {
      if (!/^(?:\.{3}|…|⋮)$/.test(text)) throw new BlockError(line, '... ต้องอยู่บรรทัดของมันเอง ใช้บอกว่ามีแถวที่ไม่ได้แสดง');
      continue;
    }
    const chunk = CHUNK.exec(text);
    if (chunk) {
      const read = readChunk(chunk[1], line);
      const twice = step.chunks.find((other) => other.name === read.name);
      if (twice) throw new BlockError(line, `chunk ${read.name} เขียนไปแล้วที่บรรทัด ${twice.line} ชื่อหนึ่งเขียนได้ครั้งเดียวต่อขั้น ตั้งชื่ออื่นหรือลบออกหนึ่งบรรทัด`);
      step.chunks.push(read);
      continue;
    }
    const address = ADDRESS.exec(text);
    if (address) {
      const row = readRow(text, address[0], line);
      const twice = step.rows.find((other) => other.at === row.at);
      if (twice) throw new BlockError(line, `มีแถว ${hex(row.at)} อยู่แล้วที่บรรทัด ${twice.line} ในขั้นเดียวกัน เหลือไว้บรรทัดเดียว`);
      step.rows.push(row);
      continue;
    }
    const field = KEY.exec(text);
    if (field) {
      const key = field[1].toLowerCase();
      if (!known.includes(key)) throw new BlockError(line, `ไม่รู้จัก ${key}: ใช้ได้แค่ ${known.join(', ')}`);
      if (!field[2]) throw new BlockError(line, `${key}: ยังไม่มีค่า`);
      // `line:` and `focus:` belong to the picture they are written in; every other key to the block.
      const [where, once] = STEPPED.includes(key) ? [step.keys, 'ใส่ได้ครั้งเดียวต่อขั้น'] : [keys, 'ใส่ได้ครั้งเดียว'];
      if (where === keys && steps.length > 1) throw new BlockError(line, `${key}: ต้องอยู่ก่อน --- อันแรก ย้ายขึ้นไปไว้ด้านบน`);
      if (where.has(key)) throw new BlockError(line, `${key}: ${once}`);
      where.set(key, { line, text: field[2] });
      continue;
    }
    throw new BlockError(line, 'อ่านบรรทัดนี้ไม่ออก แถวเขียนเป็น address | ช่อง | ช่อง ส่วน chunk เขียนเป็น chunk ชื่อ @ address: สถานะ และขั้นใหม่เขียนเป็น --- คำอธิบาย');
  }

  // The same ids ```memory takes: `#id:2` in an address has to read as one.
  const id = keys.get('id');
  if (id && !/^[a-z][\w-]*$/i.test(id.text)) throw new BlockError(id.line, 'id ใช้ได้เฉพาะ a-z, 0-9, - และ _ ขึ้นต้นด้วยตัวอักษร');
  const code = keys.get('code');
  if (code && code.text.toLowerCase() !== 'above') throw new BlockError(code.line, 'code: ใช้ได้แค่ above (code block ที่อยู่ติดด้านบน)');

  const chosen = keys.get('allocator');
  const [called = 'glibc', ...words] = chosen ? chosen.text.toLowerCase().split(/\s+/) : [];
  const profile = PROFILES.find((one) => one.names.includes(called));
  if (!profile) {
    throw new BlockError(chosen!.line, `ไม่รู้จัก allocator ${called} ใช้ได้แค่ glibc (ใส่ version ได้ เช่น glibc 2.35), slub และ nt`);
  }
  for (const [key, written] of keys) {
    const owners = PROFILES.filter((one) => one.keys.includes(key));
    if (owners.length && !owners.includes(profile)) {
      throw new BlockError(written.line, `${key}: ใช้กับ allocator: ${owners.map((one) => one.names[0]).join(' หรือ ')} เท่านั้น block นี้เป็น ${profile.names[0]} ลบบรรทัดนี้ออก หรือแก้ allocator:`);
    }
  }
  const allocator = profile.open(words, chosen?.line ?? 0, (name) => keys.get(name));
  if (!steps[0].rows.length) {
    throw new BlockError(0, 'ยังไม่มีแถว เขียนบรรทัดละ 16 byte เป็น address | ช่อง +0x0 | ช่อง +0x8 หรือวางผลของ x/8gx ลงไปได้เลย');
  }

  const hues = new Map<string, string>();
  for (const step of steps) for (const { name } of step.chunks) if (!hues.has(name)) hues.set(name, HUES[hues.size % HUES.length]);

  const rows = new Map<bigint, Row>();
  const chunks = new Map<string, Chunk>();
  const env: Env = {
    value: (at) => rows.get(rowOf(at))?.values[at & 8n ? 1 : 0],
    named(at) {
      for (const chunk of chunks.values()) if (chunk.at === at) return chunk.name;
    },
  };
  const states = Object.keys(allocator.states);
  let lines: number[] = [];

  const pictures = steps.map((step, nth): Picture => {
    const changed = new Set<bigint>();
    for (const row of step.rows) {
      const before = rows.get(row.at);
      // A colour stays on its cell until another one, or `#none`, is written there.
      const colors = row.colors.map((color, cell) => (color === 'none' ? undefined : (color ?? before?.colors[cell]))) as Row['colors'];
      if (nth) row.values.forEach((value, cell) => (!before || before.values[cell] !== value) && changed.add(row.at + 8n * BigInt(cell)));
      rows.set(row.at, { ...row, colors });
    }
    for (const { line, name, at, state, size, note } of step.chunks) {
      const before = chunks.get(name);
      if (at === undefined && !before) {
        throw new BlockError(line, `ยังไม่มี chunk ชื่อ ${name} ครั้งแรกต้องบอก address ด้วย เช่น chunk ${name} @ ${hex(step.rows[0]?.at ?? steps[0].rows[0].at)}: ${states[0]}`);
      }
      if (state === 'gone') {
        chunks.delete(name);
        continue;
      }
      const known = own(allocator.states, state);
      if (!known) throw new BlockError(line, `ไม่รู้จักสถานะ ${state} ของ ${profile.names[0]} ใช้ได้แค่ ${states.join(', ')} หรือ gone เพื่อเอา chunk ออกจากภาพ`);
      if (known.refuse) throw new BlockError(line, known.refuse);
      if (at !== undefined && at % allocator.align) {
        throw new BlockError(line, `address ของ chunk ${name} ต้องหารด้วย ${hex(allocator.align)} ลงตัว ${hex(at)} ไม่ใช่ ลองใช้ ${hex(at - (at % allocator.align))}`);
      }
      // With an address the chunk is written anew; without one only what the line says changes.
      chunks.set(name, at === undefined ? { ...before!, line, state, size: size ?? before!.size, note: note ?? before!.note } : { line, name, at, state, size, note: note ?? '' });
    }
    // A `#word` that is no colour has to be a chunk of this picture: anything else is a typo.
    for (const row of step.rows) {
      const stray = row.spills.find((name) => name !== undefined && !chunks.has(name));
      if (stray !== undefined) {
        const declared = chunks.size ? ` (มี ${[...chunks.keys()].join(', ')})` : '';
        throw new BlockError(row.line, `ไม่รู้จัก #${stray} ใช้ได้แค่${PAINTS} หรือ #ชื่อ ของ chunk ที่ประกาศไว้${declared} เพื่อบอกว่าช่องนี้ถูกเขียนล้นมาจาก chunk นั้น`);
      }
    }

    const parts = [...chunks.values()].map((chunk): Part => {
      const size = allocator.size(chunk, env);
      // A row of a later step may have taken the size away from a chunk no line of that step names.
      if (typeof size === 'string') throw new BlockError(chunk.line, nth ? `${size} (ภาพหลัง --- อันที่ ${nth})` : size);
      const state = allocator.states[chunk.state];
      return { chunk, hue: hues.get(chunk.name)!, kind: state.kind, state: state.shown ?? chunk.state, size, ...allocator.extent(chunk, size), fields: allocator.fields(chunk, size, env) };
    });

    const numbered = step.keys.get('line');
    if (numbered && !code) throw new BlockError(numbered.line, 'line: ต้องใช้คู่กับ code: above เพิ่มบรรทัด code: above ไว้ก่อน --- อันแรก');
    // The lines of a step stay those of the next one until it names its own.
    if (numbered) lines = lineNumbers(numbered.text, numbered.line);
    const picture: Picture = { caption: nth ? step.caption : (keys.get('caption')?.text ?? ''), rows: [...rows.values()].sort((a, b) => (a.at < b.at ? -1 : 1)), parts, changed, lines };

    const focus = step.keys.get('focus');
    if (!focus) picture.focus = opening(picture);
    else if (!/^none$/i.test(focus.text)) {
      const at = numberOf(focus.text);
      if (at === undefined || at % 8n || !rows.has(rowOf(at))) {
        throw new BlockError(focus.line, `focus: ต้องเป็น address ของช่องที่อยู่ในภาพ คือ address ของแถว หรือ address ของแถว + 8 เช่น focus: ${hex(picture.rows[0].at + 8n)} หรือ focus: none`);
      }
      picture.focus = at;
    }
    return picture;
  });

  return { title: keys.get('title')?.text, id: id?.text, name: profile.names[0], badge: allocator.badge, noun: allocator.noun, data: allocator.data, code: code?.line, hues, pictures };
}

/** Every cell of a picture, in reading order. */
const cellsOf = (picture: Picture) => picture.rows.flatMap((row) => [row.at, row.at + 8n]);

/** The cell a step opens on when its author named none: what it changed, a field before plain data; else the first header there is. */
function opening(picture: Picture) {
  const labelled = (at: bigint) => claim(at, picture.parts).named;
  const changed = cellsOf(picture).filter((at) => picture.changed.has(at));
  const all = cellsOf(picture);
  return changed.find(labelled) ?? changed[0] ?? all.find((at) => labelled(at)?.field.role === 'head') ?? all.find(labelled) ?? all[0];
}

/* ---------------------------------------------------------------------------
 * Whose a cell is
 * ------------------------------------------------------------------------ */

/** Below this a value is a size or a count, not an address: it gets no `→ NAME`. */
const TINY = 0x1000n;

/**
 * Whose a cell is, and what it is called. A chunk that gives the cell a meaning has it before a
 * chunk in use whose last 8 bytes it is, that one before the chunk whose header row it opens, and
 * that one before a chunk that merely covers it; among equals the smallest chunk wins. The label
 * is the field's own, whoever the cell belongs to: the `prev_size` of a chunk whose neighbour is
 * in use names a cell that is the neighbour's.
 */
function claim(at: bigint, parts: Part[]) {
  let owner: Part | undefined;
  let named: { field: Field; part: Part } | undefined;
  let rank = -1;
  for (const part of parts) {
    const field = part.fields.find((one) => one.at === at);
    const mine = field && field.role !== 'prev' ? 3 : part.tail === at ? 2 : field ? 1 : at >= part.from && at < part.to ? 0 : -1;
    if (mine > rank || (mine === rank && mine >= 0 && part.size <= owner!.size)) [owner, rank] = [part, mine];
    if (!field) continue;
    const [weight, other] = [field.role === 'prev' ? 0 : 1, !named ? -1 : named.field.role === 'prev' ? 0 : 1];
    if (weight > other || (weight === other && part.size <= named!.part.size)) named = { field, part };
  }
  return { owner, named };
}

/**
 * The address a cell holds, when it holds one, and the chunk it names by its header or by its
 * data, whichever the cell is more likely to mean. A header holds numbers; anything else may hold
 * an address, and a field that is a pointer always does.
 */
function aim(value: Value, field: Field | undefined, parts: Part[], data: bigint) {
  const plain = field?.role === 'head' || (field?.role === 'prev' && !field.dim) || value === undefined || value < TINY ? undefined : value;
  const pointer = field?.pointer ?? plain;
  if (pointer === undefined) return undefined;
  const header = parts.find((part) => part.chunk.at === pointer);
  const body = parts.find((part) => part.chunk.at + data === pointer);
  const to = field?.pointer === undefined ? 'data' : (field.to ?? 'data');
  return { pointer, part: to === 'chunk' ? (header ?? body) : (body ?? header) };
}

/* ---------------------------------------------------------------------------
 * The strip
 * ------------------------------------------------------------------------ */

/** How the reader has the strip now; the page holds it with none of these. */
export interface View {
  /** Addresses and values alone, as `x/gx` prints them. */
  raw?: boolean;
  /** Rows of plain data the reader unfolded, by address. A run with one of them in it is open. */
  open?: Set<bigint>;
  /** A cell the reader pinned: its row is not folded away. */
  keep?: bigint;
}

/** One cell of a picture, and all there is to say of it. */
interface Cell {
  at: bigint;
  value: Value;
  color?: string;
  spill?: string;
  owner?: Part;
  field?: Field;
  /** The chunk the cell points to. */
  aimed?: Part;
  /** The cell is its owner's, and lies in the segment of the next chunk: the last 8 bytes of a chunk in use. */
  lent: boolean;
  /** Its owner's data starts here: the address the program was given. */
  opens: boolean;
  changed: boolean;
}

/** Consecutive rows that are one block of the strip: a chunk, or rows of no declared chunk. */
interface Segment {
  part?: Part;
  /** The addresses of its first and its last row. */
  top: bigint;
  bottom: bigint;
  /** How many segments it lies in. */
  depth: number;
}

/**
 * A line of the strip. `fold`: plain rows folded away, or, when `open`, the way to fold them again.
 * `hole`: rows inside a chunk the author did not write. `cut`: rows of no chunk that are not in the picture.
 */
type Line = { lo: bigint; hi: bigint; inner?: Segment } & ({ kind: 'row'; row: Row; cells: [Cell, Cell] } | { kind: 'fold'; open: boolean } | { kind: 'hole' } | { kind: 'cut' });

/** A run of plain rows longer than this is folded to its first and its last. */
const RUN = 4;

const covers = (segment: Segment, line: { lo: bigint; hi: bigint }) => segment.top <= line.lo && segment.bottom >= line.hi;

/** The segments of a picture, an outer one before the ones in it, and its lines in the order of their addresses. */
function layout(picture: Picture, data: bigint, view: View): { segments: Segment[]; lines: Line[] } {
  const { rows } = picture;
  const parts = view.raw ? [] : picture.parts;
  const ranges = parts.map((part) => {
    const [top, bottom] = [rowOf(part.from), rowOf(part.to - 8n)];
    // Two objects of a slab may share a row. It is drawn with the second one, as the header row of a glibc chunk is.
    const shared = part.to & 8n && bottom > top && parts.some((other) => other.from === part.to);
    return { part, top, bottom: shared ? bottom - 0x10n : bottom };
  });
  // A chunk with a row in the picture is drawn whole, though its first or last rows are not written.
  const [first, last] = [rows[0].at, rows.at(-1)!.at];
  const touched = ranges.filter((one) => one.top <= last && one.bottom >= first);
  const lo = touched.reduce((least, one) => (one.top < least ? one.top : least), first);
  const hi = touched.reduce((most, one) => (one.bottom > most ? one.bottom : most), last);

  const segments: Segment[] = [];
  // The chunk that starts first is the outer one; of two that start together, the larger.
  const ordered = ranges.filter((one) => one.top <= hi && one.bottom >= lo).sort((a, b) => (a.top !== b.top ? (a.top < b.top ? -1 : 1) : a.bottom > b.bottom ? -1 : 1));
  for (const one of ordered) {
    const around = segments.filter((other) => other.top <= one.bottom && other.bottom >= one.top).map((other) => other.depth);
    segments.push({ ...one, depth: Math.max(-1, ...around) + 1 });
  }
  const chunks = [...segments];
  // Rows of no chunk are a segment too, one without a name.
  for (const { at } of rows) {
    if (chunks.some((segment) => covers(segment, { lo: at, hi: at }))) continue;
    const before = segments.find((segment) => !segment.part && segment.bottom === at - 0x10n);
    if (before) before.bottom = at;
    else segments.push({ top: at, bottom: at, depth: 0 });
  }
  segments.sort((a, b) => (a.top !== b.top ? (a.top < b.top ? -1 : 1) : a.depth - b.depth));

  const innermost = (line: { lo: bigint; hi: bigint }) => segments.reduce<Segment | undefined>((best, one) => (covers(one, line) && (!best || one.depth > best.depth) ? one : best), undefined);
  const cellOf = (row: Row, side: 0 | 1): Cell => {
    const at = row.at + 8n * BigInt(side);
    const value = row.values[side];
    const base = { at, value, color: row.colors[side], spill: view.raw ? undefined : row.spills[side], changed: picture.changed.has(at) };
    if (view.raw) return { ...base, lent: false, opens: false };
    const { owner, named } = claim(at, parts);
    const home = segments.find((segment) => segment.part && segment.part === owner);
    const lent = owner !== undefined && !(home && covers(home, { lo: row.at, hi: row.at }));
    return { ...base, owner, field: named?.field, aimed: aim(value, named?.field, parts, data)?.part, lent, opens: data > 0n && !named && at === (owner && owner.chunk.at + data) };
  };

  const lines: Line[] = [];
  /** The rows from `from` up to `to` that are not in the picture, a line for each stretch that lies in the same chunks. */
  const missing = (from: bigint, to: bigint) => {
    const edges = chunks.flatMap((segment) => [segment.top, segment.bottom + 0x10n]).filter((at) => at > from && at < to);
    const stops = [...new Set([from, ...edges, to])].sort((a, b) => (a < b ? -1 : 1));
    for (let n = 1; n < stops.length; n++) {
      const range = { lo: stops[n - 1], hi: stops[n] - 0x10n };
      const inner = innermost(range);
      lines.push(inner ? { ...range, inner, kind: 'hole' } : { ...range, kind: 'cut' });
    }
  };
  let next = lo;
  for (const row of rows) {
    if (row.at > next) missing(next, row.at);
    const range = { lo: row.at, hi: row.at };
    lines.push({ ...range, inner: innermost(range), kind: 'row', row, cells: [cellOf(row, 0), cellOf(row, 1)] });
    next = row.at + 0x10n;
  }
  if (next <= hi) missing(next, hi + 0x10n);
  return { segments, lines: view.raw ? lines : folded(lines, segments, picture.focus, view) };
}

/** The lines with every long run of plain rows folded: its first row, what is hidden, its last row. */
function folded(lines: Line[], segments: Segment[], focus: bigint | undefined, view: View): Line[] {
  /** Nothing on the row asks to be read. */
  const plain = (line: Line) =>
    line.kind === 'row' &&
    !line.row.note &&
    ![focus, view.keep].some((at) => at !== undefined && rowOf(at) === line.lo) &&
    line.cells.every((cell) => !cell.field && !cell.color && !cell.spill && !cell.changed && !cell.aimed && !cell.lent);
  const around = (line: Line) => segments.filter((segment) => covers(segment, line));
  const out: Line[] = [];
  for (let from = 0; from < lines.length; ) {
    let to = from;
    if (plain(lines[from])) {
      const home = around(lines[from]);
      const same = (line: Line) => around(line).length === home.length && home.every((segment) => covers(segment, line));
      while (to + 1 < lines.length && plain(lines[to + 1]) && same(lines[to + 1])) to++;
    }
    const run = lines.slice(from, to + 1);
    from = to + 1;
    if (run.length <= RUN) {
      out.push(...run);
      continue;
    }
    const hidden = run.slice(1, -1);
    const open = hidden.some((line) => view.open?.has(line.lo));
    out.push(run[0], { kind: 'fold', open, lo: hidden[0].lo, hi: hidden.at(-1)!.hi, inner: run[0].inner }, ...(open ? hidden : []), run.at(-1)!);
  }
  return out;
}

/** A segment on the tracks of the strip, from grid line `begin` to `end`. */
interface Placed extends Segment {
  begin: number;
  end: number;
  /** It touches the segment before it, or the one after it. */
  joinsTop: boolean;
  joinsBottom: boolean;
}

/**
 * The tracks of the strip (`grid-template-rows`): the lines, and the room around them. A track is
 * as high as its variable says (src/styles/blocks/heap.css); an `auto` one, for the heading of a
 * chunk or the note of a row, is as high as the text in it.
 */
function place(segments: Segment[], lines: Line[]) {
  const tracks: string[] = [];
  /** Adds a track and says which one it is. */
  const add = (size: string) => tracks.push(size);
  const placed: Placed[] = [];
  const at: { row: number; note: number }[] = [];
  const startsAt = (n: number) => (n < lines.length ? segments.filter((segment) => segment.top === lines[n].lo) : []);

  lines.forEach((line, n) => {
    for (const segment of startsAt(n)) {
      const level = segments.filter((other) => other.depth === segment.depth);
      const joinsTop = level.some((other) => other.bottom === segment.top - 0x10n);
      const joinsBottom = level.some((other) => other.top === segment.bottom + 0x10n);
      if (segment.depth && !joinsTop) add('var(--hp-nest)');
      const begin = add('auto');
      add('var(--hp-edge)');
      placed.push({ ...segment, begin, end: 0, joinsTop, joinsBottom });
    }
    const tall = line.kind === 'row' && line.cells.some((cell) => cell.field || cell.aimed || cell.spill || cell.opens);
    const row = add(line.kind === 'cut' ? 'var(--hp-cut)' : line.kind !== 'row' ? 'var(--hp-band)' : tall ? 'var(--hp-tall)' : 'var(--hp-low)');
    at.push({ row, note: line.kind === 'row' && line.row.note ? add('auto') : 0 });
    const inside = placed.filter((one) => covers(one, line));
    const ending = inside.filter((one) => one.bottom === line.hi).sort((a, b) => b.depth - a.depth);
    for (const one of ending) {
      const deeper = inside.filter((other) => other.depth > one.depth);
      if (!deeper.length) add('var(--hp-edge)');
      // An outer segment closes behind one that runs on past its end.
      else if (deeper.every((other) => ending.includes(other))) add('var(--hp-nest)');
      one.end = tracks.length + 1;
    }
    const inner = ending[0];
    if (inner?.depth && !inner.joinsBottom && inside.length > ending.length) add('var(--hp-nest)');
  });
  return { tracks, placed, at };
}

/** The name of a chunk in its colour. */
const chip = (part: Part) => h('b', { className: ['blk-pill', 'hp-name'], dataHue: part.hue, ...(part.kind === 'fake' && { dataFake: '' }) }, part.chunk.name);

/** The strip of one step, as the page holds it, or as the reader has it. */
export function draw(heap: Heap, nth: number, view: View = {}): Hast {
  const picture = heap.pictures[nth];
  const { segments, lines } = layout(picture, heap.data, view);
  const { tracks, placed, at } = place(segments, lines);
  const stop = picture.focus ?? picture.rows[0].at;

  const cell = (one: Cell) => {
    const { field, owner, aimed, spill, color } = one;
    const shown = one.value === undefined ? '?' : hex(one.value);
    const pills = (field?.pills ?? []).map((pill) => h('span', { className: ['hp-pill'], ...(pill.on && { dataOn: '' }), ...(pill.flag && !pill.on && { dataClear: '' }) }, pill.text));
    // Beside a short value there is room for what the allocator reads in it; a long one has its line to itself.
    const beside = shown.length <= 10;
    const spilled = spill === undefined ? undefined : heap.hues.get(spill);
    const tags = [
      ...(beside ? [] : pills),
      aimed && h('span', { className: ['hp-ptr'], dataTo: aimed.chunk.name, dataHue: aimed.hue }, `→ ${aimed.chunk.name}`),
      spill !== undefined && h('span', { className: ['hp-from'], dataHue: spilled }, `← ${spill}`),
      one.lent && spill === undefined && h('span', { className: ['hp-whose'], dataHue: owner!.hue }, h('span', { className: ['hp-more'] }, 'data '), `ของ ${owner!.chunk.name}`),
    ];
    const label = field?.label ?? (one.opens ? 'data' : undefined);
    // Whose bytes they are, when they are not of the chunk the row is drawn in: the light on the cell is of that chunk, whatever colour the author gave it.
    const hue = spilled ?? (one.lent ? owner!.hue : undefined);
    return h(
      'div',
      {
        className: ['hp-cell'],
        role: 'cell',
        tabIndex: one.at === stop ? 0 : -1,
        dataAt: hex(one.at),
        ariaLabel: [hex(one.at), field?.label, shown].filter(Boolean).join(' '),
        ...(owner && { dataChunk: owner.chunk.name }),
        ...(field && { dataField: field.label, dataRole: field.role }),
        ...(field?.dim && { dataDim: '' }),
        ...(hue && { dataHue: hue }),
        ...(one.lent && { dataLent: '' }),
        ...(spill !== undefined && { dataSpill: spill }),
        ...(color && { dataColor: color }),
        ...(one.changed && { dataChanged: '' }),
        ...(one.at === picture.focus && { dataShown: '' }),
      },
      spilled && h('i', { className: ['hp-hatch'], dataHue: spilled, ariaHidden: 'true' }),
      (label || tags.some(Boolean)) && h('span', { className: ['hp-top'] }, label && h('span', { className: ['hp-label'] }, label), tags),
      h('span', { className: ['hp-line'] }, h('span', { className: ['hp-value'] }, shown), beside && pills),
    );
  };

  /** The end of an address, by which the rows of one heap differ. All of it is in its tip, in the inspector and in the raw view. */
  const short = (address: string) => (address.length > 8 ? `…${address.slice(-4)}` : address);

  /*
   * The last 8 bytes of a chunk in use are the first cell of the header row after it. Its light falls
   * there out of its segment, on the next chunk behind the name of that one, down to the cell.
   */
  const reaches = lines.flatMap((line, n) => {
    const owner = line.kind === 'row' && line.cells[0].lent ? line.cells[0].owner! : undefined;
    if (!owner) return [];
    const { row } = at[n];
    const from = placed.find((one) => one.part === owner && one.end <= row);
    const into = placed.find((one) => one.top === line.lo && one.part && one.part === line.inner?.part);
    return [{ owner, begin: from?.end ?? into?.begin ?? row, end: row + 1, depth: Math.max(from?.depth ?? 0, into?.depth ?? 0) }];
  });

  const heading = ({ part, begin }: Placed) => {
    const { chunk, hue, kind, state, size } = part!;
    return h(
      'div',
      { className: ['hp-strip'], role: 'row', dataChunk: chunk.name, dataState: chunk.state, dataHue: hue, style: `--cap:${begin}` },
      // A name, a state and a number: nothing a search should find the page by.
      h('b', { className: ['blk-pill', 'hp-name'], role: 'cell', tabIndex: -1, dataPagefindIgnore: true, ...(kind === 'fake' && { dataFake: '' }) }, chunk.name),
      h(
        'span',
        { className: ['hp-meta'], role: 'cell' },
        h('span', { className: ['hp-state'], dataPagefindIgnore: true }, `${state} · ${hex(size)}`),
        // Shown only where the rows have no room for whole addresses.
        h('span', { className: ['hp-at'], dataPagefindIgnore: true }, hex(chunk.at)),
        chunk.note && h('span', { className: ['hp-chunk-note'] }, inline(chunk.note)),
      ),
    );
  };

  const body = lines.flatMap((line, n) => {
    const { row, note } = at[n];
    const props = { role: 'row', dataPagefindIgnore: true, ...(line.inner?.part && { dataHue: line.inner.part.hue }), style: `grid-row:${row}` };
    const bytes = `${hex(line.hi - line.lo + 0x10n)} byte`;
    if (line.kind === 'cut') return [h('div', { className: ['hp-cut'], ...props }, h('span', { role: 'cell' }, `⋮ ${bytes}`))];
    if (line.kind === 'hole') return [h('div', { className: ['hp-fold'], ...props }, h('span', { className: ['hp-hole'], role: 'cell' }, `⋯ ${bytes}`))];
    if (line.kind === 'fold') {
      const button = h(
        'button',
        { type: 'button', className: ['hp-band'], tabIndex: -1, dataFrom: hex(line.lo), dataTo: hex(line.hi), ariaExpanded: String(line.open), title: line.open ? `ย่อ ${bytes} นี้กลับ` : `กดเพื่อดู ${bytes} นี้` },
        line.open ? 'ย่อ' : `⋯ ${bytes}`,
      );
      return [h('div', { className: ['hp-fold'], ...props }, h('span', { role: 'cell' }, button))];
    }
    const { cells } = line;
    const full = hex(line.lo);
    const kind = cells.some((one) => one.field?.role === 'head' || one.field?.role === 'prev') ? 'head' : cells.some((one) => one.field) ? 'field' : 'data';
    return [
      h(
        'div',
        { className: ['hp-row'], ...props, dataAt: full, dataKind: kind },
        h('span', { className: ['hp-addr'], role: 'rowheader', title: full }, h('span', { className: ['hp-full'] }, full), h('span', { className: ['hp-short'] }, short(full))),
        h('div', { className: ['hp-pair'], role: 'presentation' }, cells.map(cell)),
      ),
      line.row.note && h('div', { className: ['hp-under'], role: 'row', dataHue: props.dataHue, style: `grid-row:${note}` }, h('span', { className: ['hp-note'], role: 'cell' }, inline(line.row.note))),
    ];
  });

  return h(
    'div',
    {
      className: ['hp-step'],
      role: 'table',
      ariaLabel: heap.pictures.length > 1 ? `ภาพ heap ขั้นที่ ${nth}` : 'ภาพ heap',
      dataStep: String(nth),
      ...(!nth && { dataOn: '' }),
      style: `grid-template-rows:${tracks.join(' ')}`,
    },
    placed.map(({ part, begin, end, depth, joinsTop, joinsBottom }) =>
      h('i', {
        className: ['hp-seg'],
        ariaHidden: 'true',
        ...(part && { dataChunk: part.chunk.name, dataHue: part.hue }),
        ...(part?.kind === 'fake' && { dataFake: '' }),
        ...(joinsTop && { dataJoinsTop: '' }),
        ...(joinsBottom && { dataJoinsBottom: '' }),
        style: `grid-row:${begin} / ${end};--depth:${depth}`,
      }),
    ),
    reaches.map(({ owner, begin, end, depth }) => h('i', { className: ['hp-reach'], ariaHidden: 'true', dataHue: owner.hue, style: `grid-row:${begin} / ${end};--depth:${depth}` })),
    placed.filter((one) => one.part).map(heading),
    body,
  );
}

/* ---------------------------------------------------------------------------
 * The inspector
 * ------------------------------------------------------------------------ */

/** The eight bytes of a cell as they lie in memory: the lowest address first. */
const bytesOf = (value: bigint) => Array.from({ length: 8 }, (_, nth) => Number((value >> BigInt(8 * nth)) & 0xffn));
const caption = (...text: (Child | Child[])[]) => h('div', { className: ['hp-i-cap'] }, ...text);
/** Bytes in a row of boxes, the ones `changed` says marked. */
const boxes = (bytes: number[], changed?: (nth: number) => boolean) =>
  h('div', { className: ['blk-bytes'] }, bytes.map((byte, nth) => h('span', { className: ['blk-byte'], ...(changed?.(nth) && { dataChanged: '' }) }, byteOf(byte))));

/** One part of what an allocator says about a cell. */
function explain(one: Anatomy, parts: Part[]): Hast {
  if (one.kind === 'say') return h('p', { className: ['hp-say'] }, inline(one.text));
  if (one.kind === 'sum') {
    return h(
      'div',
      { className: ['hp-sum'] },
      one.lines.map((line) => {
        const named = parts.find((part) => part.chunk.name === line.chunk);
        return h(
          'div',
          { className: ['hp-sum-line'] },
          line.label && h('span', { className: ['hp-sum-label'] }, line.label),
          h('code', { className: ['hp-sum-expr'] }, line.expr),
          h('code', { className: ['hp-sum-result'] }, `= ${line.result}`),
          named && chip(named),
        );
      }),
    );
  }
  if (one.kind === 'bits') {
    const flags = new Set(one.spans.flatMap((span) => (span.flag ? [span.from] : [])));
    return h(
      'div',
      { className: ['hp-bits'] },
      caption('byte แรก ', h('code', { className: ['hp-i-code'] }, byteOf(one.byte)), ' ทีละ bit'),
      h(
        'div',
        { className: ['hp-bitrow'] },
        [7, 6, 5, 4, 3, 2, 1, 0].map((bit) =>
          h('span', { className: ['hp-bit'], dataBit: String(bit), ...((one.byte >> bit) & 1 && { dataOn: '' }), ...(flags.has(bit) && { dataFlag: '' }) }, h('i', {}, String(bit)), h('b', {}, String((one.byte >> bit) & 1))),
        ),
        one.spans.map((span) => h('span', { className: ['hp-bitname'], style: `grid-column:${8 - span.from} / ${9 - span.to}`, ...(span.flag && { dataFlag: '' }) }, span.name)),
      ),
    );
  }
  if (one.kind === 'flags') {
    return h(
      'dl',
      { className: ['hp-flags'] },
      one.rows.map((row) =>
        h(
          'div',
          { className: ['hp-flag'], dataFlag: row.letter, ...(row.quiet && { dataQuiet: '' }) },
          h('dt', {}, h('span', { className: ['hp-pill'], ...(row.value > 0 ? { dataOn: '' } : { dataClear: '' }) }, row.letter)),
          h('dd', {}, h('code', { className: ['hp-i-code'] }, `${row.name} = ${row.value}`), h('span', {}, row.text)),
        ),
      ),
    );
  }
  const bytes = bytesOf(one.value);
  let from = 0;
  return h(
    'div',
    { className: ['hp-split'] },
    caption('byte ของค่าที่ถอดแล้ว แบ่งตาม field'),
    h(
      'div',
      { className: ['hp-splitrow'] },
      one.fields.map((field, nth) => {
        const cut = bytes.slice(from, (from += field.bytes));
        return h('span', { className: ['hp-group'], style: `grid-column:span ${field.bytes}` }, boxes(cut), h('i', {}, String(nth + 1)));
      }),
    ),
    h(
      'ol',
      { className: ['hp-fields'] },
      one.fields.map((field) => h('li', {}, h('b', {}, field.name), ' ', h('code', { className: ['hp-i-code'] }, field.raw), field.text && h('span', {}, ` ${field.text}`))),
    ),
  );
}

/** `+ 0x18`, or `- 0x8` for a cell that lies before what it is counted from. */
const offsetOf = (at: bigint, from: bigint) => (at < from ? `- ${hex(from - at)}` : `+ ${hex(at - from)}`);

/**
 * What the inspector says of one cell of one step: whose it is, its value and its bytes, what the
 * allocator reads in it, where it points, and the note of its row. Without a cell, the hint.
 */
export function inspect(heap: Heap, nth: number, at: bigint | undefined): Hast {
  const picture = heap.pictures[nth];
  const row = at === undefined ? undefined : picture.rows.find((one) => one.at === rowOf(at));
  if (at === undefined || !row) return h('div', { className: ['hp-info'] }, h('p', { className: ['hp-hint'] }, HINT));
  const side = at & 8n ? 1 : 0;
  const value = row.values[side];
  const { owner, named } = claim(at, picture.parts);
  const field = named?.field;
  const old = nth > 0 && picture.changed.has(at) ? heap.pictures[nth - 1].rows.find((one) => one.at === row.at)?.values[side] : undefined;
  const before = old === undefined ? undefined : bytesOf(old);
  const bytes = value === undefined ? undefined : bytesOf(value);
  const text = bytes?.every((byte) => byte >= 0x20 && byte < 0x7f) ? String.fromCharCode(...bytes) : '';
  const inside = owner && h('code', { className: ['hp-i-code'] }, offsetOf(at, owner.chunk.at + heap.data));
  const spill = row.spills[side];

  const aimed = aim(value, field, picture.parts, heap.data);
  let where: Child[] = [];
  if (aimed?.part) {
    const whole = heap.data === 0n ? '' : aimed.pointer === aimed.part.chunk.at ? 'header ของ ' : 'data ของ ';
    where = [`${whole}${heap.noun} `, chip(aimed.part)];
  } else if (aimed && field?.pointer !== undefined) {
    where = [aimed.pointer === 0n ? 'ไม่ได้ชี้ไปไหน' : picture.rows.some((one) => one.at === rowOf(aimed.pointer)) ? 'แถวในภาพนี้ ที่ไม่ได้ประกาศเป็น chunk' : 'อยู่นอกภาพนี้'];
  }

  return h(
    'div',
    { className: ['hp-info'], dataAt: hex(at) },
    h(
      'div',
      { className: ['hp-i-head'] },
      h('div', { className: ['blk-insp-name', 'hp-i-field'] }, field?.label ?? (owner ? 'data' : 'นอก chunk')),
      h('div', { className: ['hp-i-title'] }, field ? [`ของ ${heap.noun} `, chip(named!.part)] : owner ? [`ของ ${heap.noun} `, chip(owner), ' ', inside] : 'ไม่ได้อยู่ใน chunk ที่ประกาศไว้'),
      h('code', { className: ['hp-i-at'] }, hex(at)),
    ),
    h(
      'div',
      { className: ['hp-i-value'] },
      old !== undefined && h('div', { className: ['hp-i-old'] }, h('s', { className: ['hp-i-before'] }, hex(old)), h('span', { className: ['hp-i-arrow'], ariaHidden: 'true' }, ' →')),
      h('div', { className: ['blk-insp-value'], ...(value !== undefined && hex(value).length > 12 && { dataLong: '' }) }, value === undefined ? 'ยังไม่รู้ค่า' : hex(value)),
    ),
    bytes &&
      h(
        'div',
        { className: ['hp-i-memory'] },
        caption('byte ใน memory จาก address ต่ำไปสูง'),
        boxes(bytes, before && ((n) => before[n] !== bytes[n])),
        text && h('div', { className: ['hp-ascii'] }, `ASCII "${text}"`),
      ),
    h(
      'div',
      { className: ['hp-anatomy'] },
      // How the bytes got there comes before what the allocator reads in them.
      spill !== undefined && h('p', { className: ['hp-say', 'hp-spilled'] }, `ช่องนี้ถูกเขียนล้นมาจาก ${heap.noun} `, h('b', { className: ['blk-pill', 'hp-name'], dataHue: heap.hues.get(spill) }, spill)),
      (field?.anatomy ?? []).map((one) => explain(one, picture.parts)),
      where.length > 0 &&
        h(
          'div',
          { className: ['hp-sum'] },
          h('div', { className: ['hp-sum-line'] }, h('span', { className: ['hp-sum-label'] }, field?.pointer === undefined ? 'ค่านี้คือ address ของ' : 'ชี้ไปที่'), field?.pointer !== undefined && h('code', { className: ['hp-sum-result'] }, hex(aimed!.pointer)), h('span', { className: ['hp-where'] }, where)),
        ),
      // A field of one chunk on a cell of another: the last 8 bytes of the chunk before, read as `prev_size`.
      field && owner && owner !== named!.part && h('p', { className: ['hp-say'] }, `8 byte นี้คือ data ของ ${heap.noun} `, chip(owner), ' ', inside),
      !named && heap.data > 0n && owner?.kind === 'used' && at === owner.chunk.at + heap.data && h('p', { className: ['hp-say'] }, `data เริ่มตรงนี้ address นี้คือค่าที่ ${heap.name === 'nt' ? 'HeapAlloc' : 'malloc'} คืนให้โปรแกรม`),
    ),
    row.note && h('p', { className: ['hp-i-note'] }, inline(row.note)),
  );
}

/** What the inspector says of a chunk: where it lies, how large it is, where its data is. */
export function summary(heap: Heap, nth: number, name: string): Hast {
  const part = heap.pictures[nth].parts.find((one) => one.chunk.name === name);
  if (!part) return inspect(heap, nth, undefined);
  const { chunk } = part;
  const range = (from: bigint, to: bigint) => h('code', { className: ['hp-i-code'] }, `${hex(from)} ถึง ${hex(to)}`);
  const fact = (label: string, ...value: Child[]) => [h('dt', {}, label), h('dd', {}, ...value)];
  return h(
    'div',
    { className: ['hp-info'], dataChunk: name },
    h('div', { className: ['hp-i-head'] }, h('div', { className: ['blk-insp-name', 'hp-i-field'] }, `${heap.noun} ${name}`), h('div', { className: ['hp-i-title'] }, chip(part), ` ${part.state}`)),
    h(
      'dl',
      { className: ['blk-facts', 'hp-facts'] },
      fact('ช่วง', range(chunk.at, chunk.at + part.size)),
      fact('ขนาด', h('code', { className: ['hp-i-code'] }, `${hex(part.size)} byte`)),
      // What the program may write: up to the cell a chunk in use borrows from the header after it.
      heap.data > 0n && fact('data', range(chunk.at + heap.data, part.tail === undefined ? part.to : part.tail + 8n)),
    ),
    part.kind === 'fake' && h('p', { className: ['hp-say'] }, 'chunk ปลอม: ไม่มีใน heap จริง เป็น byte ที่วางไว้ให้ allocator อ่านเป็น chunk'),
    chunk.note && h('p', { className: ['hp-i-note'] }, inline(chunk.note)),
  );
}

/** What pointing at a cell lights up in the strip: the cells it talks about, the rows it leads to, and an arrow to one of them. */
export interface Links {
  /** The chunk whose segment is outlined. */
  lit?: string;
  /** Rows marked, by their address; and chunks whose name is. */
  rows: bigint[];
  strips: string[];
  /** The row an arrow in the margin leads to, from the row of the cell. */
  arrow?: bigint;
}

export function linksOf(heap: Heap, nth: number, at: bigint): Links {
  const picture = heap.pictures[nth];
  const shown = (row: bigint) => picture.rows.some((one) => one.at === row);
  const value = picture.rows.find((one) => one.at === rowOf(at))?.values[at & 8n ? 1 : 0];
  const { named } = claim(at, picture.parts);
  const field = named?.field;
  const out: Links = { rows: [], strips: [] };
  const lead = (to: bigint, arrow: boolean) => {
    const start = picture.parts.find((part) => part.chunk.at === to);
    if (start) out.strips.push(start.chunk.name);
    if (!shown(rowOf(to))) return;
    out.rows.push(rowOf(to));
    if (arrow && rowOf(to) !== rowOf(at)) out.arrow = rowOf(to);
  };
  if (field?.role === 'head') {
    out.lit = named!.part.chunk.name;
    if (field.next !== undefined) lead(field.next, false);
  } else if (field?.back !== undefined && !field.dim) {
    lead(field.back, true);
  } else {
    const aimed = aim(value, field, picture.parts, heap.data);
    if (aimed?.part) out.strips.push(aimed.part.chunk.name);
    if (aimed && (aimed.part || field?.pointer !== undefined) && shown(rowOf(aimed.pointer))) {
      out.rows.push(rowOf(aimed.pointer));
      if (rowOf(aimed.pointer) !== rowOf(at)) out.arrow = rowOf(aimed.pointer);
    }
  }
  return out;
}

export function render(source: string, meta: Meta): Hast {
  const heap = parse(source);
  const { pictures } = heap;
  const last = pictures.length - 1;
  // How deep the segments lie in one another, and how long the longest address is, say how wide the parts of the strip are in every step.
  const lanes = 1 + Math.max(...pictures.flatMap((picture) => layout(picture, heap.data, {}).segments.map((segment) => segment.depth)));
  const address = Math.max(...pictures.flatMap((picture) => picture.rows.map((row) => hex(row.at).length)));
  const button = (props: Record<string, unknown>, label: string) => h('button', { type: 'button', ...props }, label);

  return h(
    'pwn-heap',
    // The text again, for the element to draw from what the page cannot hold: every other step, every other cell.
    { dataSource: source, ...(heap.id && { dataId: heap.id }), ...(heap.code && { dataCode: String(heap.code) }) },
    card(
      {
        kind: 'heap',
        title: heap.title ?? meta.title ?? 'Heap',
        actions: [
          h('span', { className: ['hp-badge'] }, heap.badge),
          // The cells read as the allocator reads them, or as plain `x/gx` prints them.
          h(
            'span',
            { className: ['blk-seg', 'hp-views'], role: 'group', ariaLabel: 'มุมมอง', dataPagefindIgnore: true },
            button({ dataHpView: 'meta', ariaPressed: 'true' }, 'Metadata'),
            button({ dataHpView: 'raw', ariaPressed: 'false' }, 'Raw'),
          ),
          last > 0 && h('span', { className: ['hp-count'], dataPagefindIgnore: true }, `0 / ${last}`),
        ],
        props: {
          dataAllocator: heap.name,
          dataView: 'meta',
          // A press anywhere on the card gives the arrow keys a place to land.
          ...(last > 0 && { dataStep: '0', dataSteps: String(last + 1), tabIndex: -1 }),
        },
      },
      h(
        'div',
        { className: ['hp-body'] },
        h(
          'div',
          { className: ['hp-scroll'], ...scrollable('ภาพ heap') },
          // Every step lies in the same place, so the card is as tall as its tallest step and nothing below it moves.
          h('div', { className: ['hp-steps'], style: `--lanes:${lanes};--address:${address}` }, draw(heap, 0)),
        ),
        // The steps' own panels lie on top of one another too. A live region: what a chosen cell is gets said.
        h('div', { className: ['hp-inspector', 'blk-insp'], ariaLive: 'polite', dataPagefindIgnore: true }, h('div', { className: ['hp-panel'], dataStep: '0', dataOn: '' }, inspect(heap, 0, pictures[0].focus))),
      ),
      // A live region: a screen reader says what a step did when the reader moves to it.
      pictures.some((picture) => picture.caption) &&
        h(
          'div',
          { className: ['hp-captions'], ariaLive: 'polite' },
          pictures.map((picture, nth) => h('p', { className: ['hp-caption'], dataStep: String(nth), ...(!nth && { dataOn: '' }) }, inline(picture.caption))),
        ),
      // The step bar of ```memory, by its own classes (src/styles/blocks/memory.css).
      last > 0 &&
        h(
          'div',
          { className: ['hp-controls', 'mv-controls'], dataPagefindIgnore: true },
          button({ className: ['blk-btn', 'mv-btn'], dataHpGo: 'prev', title: 'ขั้นก่อนหน้า', disabled: true }, '←'),
          h(
            'div',
            { className: ['mv-track'] },
            pictures.map((_, nth) => button({ className: ['mv-seg'], dataHpGo: String(nth), title: nth ? `ขั้นที่ ${nth}` : 'เริ่มต้น', ...(!nth && { ariaCurrent: 'step' }) }, '')),
          ),
          button({ className: ['blk-btn', 'mv-btn'], dataHpGo: 'next', title: 'ขั้นถัดไป' }, '→'),
          button({ className: ['blk-btn', 'blk-btn-primary', 'mv-btn', 'mv-play'], dataHpGo: 'play' }, '▶ เล่น'),
        ),
    ),
  );
}

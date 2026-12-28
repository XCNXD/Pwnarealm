import { BlockError, card, h, inline } from './shared.ts';
import type { Child, Hast, Meta } from './shared.ts';

/**
 * ```bits: a byte before and after, and between the two its eight bits, which the reader presses to flip.
 *
 *   ```bits
 *   id: jz                        optional: the name an instruction of a ```graph block follows this byte by (`@jz`)
 *   title: ลอง flip ดู            optional heading
 *   value: 0x41                   the byte, written 0x41, 65 or 0b01000001
 *   bit: 5                        optional, 0-7: this bit is already flipped when the block first shows
 *   flips: 1                      optional: at most this many bits may differ from `value` at once
 *   0x41 = ตัว `A`                any number of lines: what the byte is called when it equals that value
 *   0x61 = ตัว `a`
 *   ```
 *
 * It reads like `*target ^= 1 << bit`: at the top the byte and what it became, in hex and in the
 * author's words; under the bits the same sum in binary, and the mask. A value without a name shows
 * its character when it is printable ASCII.
 *
 * The page holds the starting state as drawn here, so it reads without a script.
 * src/scripts/bits.ts flips the cells and writes the values again; it imports the helpers below, so
 * this module and what it imports must stay free of node, of the DOM and of work at load time.
 *
 * A block with an `id:` tells the page about every click (`CHANGE` below), which is how the
 * instruction a ```graph block marks with `@id` (src/lib/blocks/graph.ts) follows the byte: the
 * first `code` in the name of the byte's value is what that instruction becomes.
 */

const KEYS = ['id', 'title', 'value', 'bit', 'flips'];
const KEY = /^([a-z]+)\s*:\s*(.*)$/i;
const NAME = /^(.*?)\s*=\s*(.*)$/;
const NUMBER = /^(?:0x[0-9a-f]+|0b[01]+|\d+)$/i;
export const BYTE = 'byte เดียว (0-255) เช่น 0x41, 65 หรือ 0b01000001';

/** The event a ```bits block with an id sends, from its card up through the document, after a click. */
export const CHANGE = 'pwn-bits';
export interface BitsChange {
  id: string;
  /** The byte the block was given. */
  value: number;
  /** The byte as the reader has made it. */
  now: number;
}

/** Bit numbers in the order of the cells: bit 7 on the left. */
export const BITS = [7, 6, 5, 4, 3, 2, 1, 0];

export const has = (byte: number, bit: number) => ((byte >> bit) & 1) === 1;
export const hex = (byte: number) => `0x${byte.toString(16).padStart(2, '0')}`;
/** The numbers of the bits set in a mask. */
export const bitsOf = (mask: number) => BITS.filter((bit) => has(mask, bit));

/** A mask of one bit the way C writes it. A mask of none, or of several, has no such form. */
export function shift(mask: number) {
  const bits = bitsOf(mask);
  return bits.length === 1 ? `1 << ${bits[0]}` : '';
}

/** A printable ASCII byte as the character C would write for it. */
export const char = (byte: number) => (byte >= 0x20 && byte < 0x7f ? `'${String.fromCharCode(byte)}'` : '');

/** `0x41`, `65` or `0b01000001` as a number; undefined for anything that is not one byte. */
export function byteOf(text: string) {
  const value = NUMBER.test(text) ? Number(text) : NaN;
  return value <= 0xff ? value : undefined;
}

interface Parsed {
  id?: string;
  title?: string;
  value: number;
  /** `value` with the bit of `bit:` flipped: what the block shows first, and goes back to. */
  start: number;
  flips?: number;
  /** Byte -> what the author calls it. */
  names: Map<number, string>;
}

function parse(source: string): Parsed {
  const fields = new Map<string, { line: number; text: string }>();
  const names = new Map<number, string>();
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (!text) continue;

    const field = KEY.exec(text);
    if (field) {
      const key = field[1].toLowerCase();
      if (!KEYS.includes(key)) throw new BlockError(line, `ไม่รู้จัก ${key}: ใช้ได้แค่ ${KEYS.join(', ')}`);
      if (!field[2]) throw new BlockError(line, `${key}: ยังไม่มีค่า`);
      if (fields.has(key)) throw new BlockError(line, `${key}: ใส่ได้ครั้งเดียว`);
      fields.set(key, { line, text: field[2] });
      continue;
    }

    // `0x61 = ตัว a`. Anything else with a `=` is taken for one too, and told what its left side must be.
    const name = NAME.exec(text);
    if (!name) throw new BlockError(line, 'อ่านบรรทัดนี้ไม่ออก เขียนเป็น `value: 0x41` หรือ `0x61 = ชื่อของค่านี้`');
    const byte = byteOf(name[1]);
    if (byte === undefined) throw new BlockError(line, `ด้านซ้ายของ = ต้องเป็น ${BYTE}`);
    if (!name[2]) throw new BlockError(line, `ยังไม่มีชื่อหลัง = เขียนเช่น ${hex(byte)} = ชื่อของค่านี้`);
    if (names.has(byte)) throw new BlockError(line, `${hex(byte)} มีชื่อแล้ว ตั้งได้ชื่อเดียว`);
    names.set(byte, name[2]);
  }

  const value = fields.get('value');
  if (!value) throw new BlockError(0, 'ยังไม่มี value เพิ่มบรรทัดเช่น value: 0x41');
  const byte = byteOf(value.text);
  if (byte === undefined) throw new BlockError(value.line, `value ต้องเป็น ${BYTE}`);
  const bit = fields.get('bit');
  if (bit && !/^[0-7]$/.test(bit.text)) throw new BlockError(bit.line, 'bit ใส่ได้แค่ 0 ถึง 7 โดย bit 0 คือตัวขวาสุด');
  const flips = fields.get('flips');
  const limit = flips && /^\d+$/.test(flips.text) ? Number(flips.text) : 0;
  if (flips && !limit) throw new BlockError(flips.line, 'flips ต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป เช่น flips: 1');
  const id = fields.get('id');
  if (id && !/^[a-z0-9-]+$/.test(id.text)) throw new BlockError(id.line, 'id ใช้ได้แค่ a-z 0-9 และ - เช่น id: jz');

  return {
    id: id?.text,
    title: fields.get('title')?.text,
    value: byte,
    start: bit ? byte ^ (1 << Number(bit.text)) : byte,
    flips: limit || undefined,
    names,
  };
}

/** The id of a block and the names it gives to values, for a ```graph block that watches it. Nothing for a block without an id, or one that cannot be read. */
export function namesOf(source: string): { id: string; names: Map<number, string> } | undefined {
  try {
    const { id, names } = parse(source);
    return id === undefined ? undefined : { id, names };
  } catch (error) {
    if (error instanceof BlockError) return undefined;
    throw error;
  }
}

const code = (text: string) => text && h('code', {}, text);

/** A byte in binary, with the bits of `mask` set apart. */
const binary = (kind: string, byte: number, mask: number) =>
  h(
    'code',
    { className: ['bt-bin'], dataRow: kind },
    BITS.map((bit) => {
      const digit = has(byte, bit) ? '1' : '0';
      return has(mask, bit) ? h('b', {}, digit) : digit;
    }),
  );

export function render(source: string, meta: Meta): Hast {
  const { id, title, value, start, flips, names } = parse(source);
  const mask = value ^ start;

  /** One side of the arrow: the byte in hex, and what it means. The spaces are for a screen reader, the page search, a copied line. */
  const side = (kind: string, label: string, byte: number, live: Record<string, unknown>, reserve?: Child) =>
    h(
      'div',
      { className: ['bt-side'], dataRow: kind, ...live },
      h('span', { className: ['bt-label'] }, label),
      ' ',
      h('code', { className: ['bt-hex'] }, hex(byte)),
      ' ',
      h('div', { className: ['bt-mean'] }, h('span', { className: ['bt-name'] }, names.has(byte) ? inline(names.get(byte)!) : code(char(byte))), reserve),
    );

  const cells = BITS.map((bit) =>
    h(
      'button',
      {
        type: 'button',
        className: ['bt-bit'],
        dataBit: String(bit),
        ariaPressed: String(has(start, bit)),
        ariaLabel: `bit ${bit}`,
        ...(has(mask, bit) && { dataFlipped: '' }),
      },
      h('span', { className: ['bt-no'] }, String(bit)),
      h('span', { className: ['bt-digit'] }, has(start, bit) ? '1' : '0'),
    ),
  );

  return card(
    {
      kind: 'bits',
      title: title ?? meta.title ?? 'ลอง flip bit',
      // One place for both: the hint until the first press, then the way back.
      actions: [
        h(
          'span',
          { className: ['bt-act'] },
          h('span', { className: ['bt-hint'], dataPagefindIgnore: true }, 'กดที่ bit เพื่อ flip'),
          h('button', { type: 'button', className: ['blk-btn', 'blk-btn-undo'], dataBtReset: '', disabled: true }, 'เริ่มใหม่'),
        ),
      ],
      props: { ...(id && { dataId: id }), dataValue: String(value), dataStart: String(start), ...(flips && { dataFlips: String(flips) }) },
    },
    h(
      'div',
      { className: ['bt-body'] },
      h(
        'div',
        { className: ['bt-eq'] },
        side('value', 'ค่าเดิม', value, {}),
        h('svg', { className: ['bt-arrow'], viewBox: '0 0 48 16', ariaHidden: 'true' }, h('path', { d: 'M1.5 8h45M39.5 1.5 46.5 8l-7 6.5' })),
        side(
          'result',
          'ผลลัพธ์',
          start,
          // A screen reader says the new result without moving focus.
          { ariaLive: 'polite', ariaAtomic: 'true' },
          // Every name, for the script to copy when the byte takes that value. Unseen, but laid out: they
          // keep the room of the longest one, so the bits stay under the pointer whatever name comes up.
          names.size > 0 &&
            h(
              'span',
              { className: ['bt-names'], ariaHidden: 'true', dataPagefindIgnore: true },
              [...names].map(([byte, text]) => h('span', { dataByte: String(byte) }, inline(text))),
            ),
        ),
      ),
      // The sum below says the same in words a search can find; eight loose digits say nothing to it.
      h('div', { className: ['bt-cells'], role: 'group', ariaLabel: `bit ของ ${hex(value)}`, dataPagefindIgnore: true }, cells),
      h(
        'div',
        { className: ['bt-sum'], ariaLive: 'polite' },
        h(
          'span',
          { className: ['bt-bins'] },
          binary('value', value, 0),
          ' ',
          h('span', { className: ['bt-op'] }, '^'),
          ' ',
          binary('mask', mask, mask),
          ' ',
          h('span', { className: ['bt-op'] }, '='),
          ' ',
          binary('result', start, mask),
        ),
        ' ',
        h(
          'span',
          { className: ['bt-mask'] },
          'mask ',
          h('code', { className: ['bt-hex'] }, hex(mask)),
          ' ',
          h('span', { className: ['bt-name'] }, code(shift(mask))),
        ),
        // Kept out of sight; the script shows it when a click would flip more bits than allowed.
        flips !== undefined &&
          flips > 1 &&
          h(
            'p',
            { className: ['bt-note'], hidden: true, dataPagefindIgnore: true },
            `flip พร้อมกันได้ไม่เกิน ${flips} bit กด bit ที่ flip อยู่เพื่อคืนค่าก่อน`,
          ),
      ),
    ),
  );
}

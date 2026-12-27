import { BlockError, card, h, inline } from './shared.ts';
import type { Hast, Meta } from './shared.ts';

/**
 * ```bits: one byte as eight cells the reader clicks to flip, with the XOR written out below.
 *
 *   ```bits
 *   title: ลอง flip ดู            optional heading
 *   value: 0x41                   the byte, written 0x41, 65 or 0b01000001
 *   bit: 5                        optional, 0-7: this bit is already flipped when the block first shows
 *   flips: 1                      optional: at most this many bits may differ from `value` at once
 *   0x41 = ตัว `A`                any number of lines: what the byte is called when it equals that value
 *   0x61 = ตัว `a`
 *   ```
 *
 * The three rows under the cells read like `*target ^= 1 << bit`: the byte, the mask, the result.
 * A value without a name shows its character when it is printable ASCII.
 *
 * The page holds the starting state as drawn here, so it reads without a script.
 * src/scripts/bits.ts flips the cells and writes the rows again; it imports the helpers below, so
 * this module and what it imports must stay free of node, of the DOM and of work at load time.
 */

const KEYS = ['title', 'value', 'bit', 'flips'];
const KEY = /^([a-z]+)\s*:\s*(.*)$/i;
const NAME = /^(.*?)\s*=\s*(.*)$/;
const NUMBER = /^(?:0x[0-9a-f]+|0b[01]+|\d+)$/i;
const BYTE = 'byte เดียว (0-255) เช่น 0x41, 65 หรือ 0b01000001';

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
function byteOf(text: string) {
  const value = NUMBER.test(text) ? Number(text) : NaN;
  return value <= 0xff ? value : undefined;
}

interface Parsed {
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

  return {
    title: fields.get('title')?.text,
    value: byte,
    start: bit ? byte ^ (1 << Number(bit.text)) : byte,
    flips: limit || undefined,
    names,
  };
}

const code = (text: string) => text && h('code', {}, text);

/** One line of the sum: the byte in binary with the bits of `mask` set apart, in hex, and what it means. */
function row(kind: string, label: string, byte: number, mask: number, meaning: Hast[] | Hast | string): Hast {
  const digits = BITS.map((bit) => {
    const digit = has(byte, bit) ? '1' : '0';
    return has(mask, bit) ? h('b', {}, digit) : digit;
  });
  // The grid sets the columns apart; the spaces are for a screen reader, the page search, a copied line.
  return h(
    'div',
    { className: ['bt-row'], dataRow: kind },
    h('span', { className: ['bt-label'] }, label),
    ' ',
    h('code', { className: ['bt-bin'] }, digits),
    ' ',
    h('code', { className: ['bt-hex'] }, hex(byte)),
    ' ',
    h('span', { className: ['bt-name'] }, meaning),
  );
}

export function render(source: string, meta: Meta): Hast {
  const { title, value, start, flips, names } = parse(source);
  const mask = value ^ start;
  const meaning = (byte: number) => (names.has(byte) ? inline(names.get(byte)!) : code(char(byte)));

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
      actions: [h('button', { type: 'button', className: ['blk-btn'], dataBtReset: '', disabled: true }, 'เริ่มใหม่')],
      props: { dataValue: String(value), dataStart: String(start), ...(flips && { dataFlips: String(flips) }) },
    },
    h(
      'div',
      { className: ['bt-body'] },
      // The rows below say the same in words a search can find; eight loose digits say nothing to it.
      h('div', { className: ['bt-cells'], role: 'group', ariaLabel: `bit ของ ${hex(value)}`, dataPagefindIgnore: true }, cells),
      // A live region: a screen reader says the new mask and result without moving focus.
      h(
        'div',
        { className: ['bt-out'], ariaLive: 'polite' },
        row('value', 'ค่าเดิม', value, 0, meaning(value)),
        row('mask', '^ mask', mask, mask, code(shift(mask))),
        row('result', '= ผลลัพธ์', start, mask, meaning(start)),
        // Kept out of sight; the script shows it when a click would flip more bits than allowed.
        flips !== undefined &&
          flips > 1 &&
          h(
            'p',
            { className: ['bt-note'], hidden: true, dataPagefindIgnore: true },
            `flip พร้อมกันได้ไม่เกิน ${flips} bit กด bit ที่ flip อยู่เพื่อคืนค่าก่อน`,
          ),
      ),
      // Every name, for the script to copy into a row when the byte takes that value.
      names.size > 0 &&
        h(
          'div',
          { className: ['bt-names'], hidden: true, dataPagefindIgnore: true },
          [...names].map(([byte, text]) => h('span', { dataByte: String(byte) }, inline(text))),
        ),
    ),
  );
}

import { BlockError, card, copyButton, h, inline, own, scrollable, takeColor, type Child, type Hast, type Meta } from './shared.ts';

/**
 * ```payload: the bytes of an exploit, written piece by piece and drawn at build time.
 *
 *   title: ret2win                    optional heading (title="…" after the language works too)
 *   win = 0x401136                    a constant; the lines below may use it
 *   badchars: scanf 00                bytes the target cannot take: hex, or scanf, gets, fgets, strcpy, read
 *   mark: 40 = return address         a labelled tick at that offset
 *   into: ret2win                     id of a memory playground the reader can pour the bytes into
 *   "A" * 32 | เต็ม buf #dim           a piece: expression | note #colour
 *   48 31 c0                          hex bytes
 *   p64(win + 4)                      p8 p16 p32 p64 of numbers and names with + - ( )
 *   p64(canary)                       a name nobody defined is a leak: its bytes show as ??
 *   cyclic(40)                        the pwntools pattern
 *   shellcode[24] * 2                 a variable of known length; any piece may end in `* n`
 *   // comment
 *
 * The same description gives three views (pieces, stack rows, pwntools code), so the picture and
 * the code a reader copies can never disagree. `word=4` after the language makes the stack rows
 * 4 bytes wide, as a 32-bit program has them.
 */

const MAX_SIZE = 4096;
const WIDTHS: Record<string, number> = { p8: 1, p16: 2, p32: 4, p64: 8 };
/** A constant or variable with one of these names would shadow what the generated Python calls. */
const RESERVED = new Set([...Object.keys(WIDTHS), 'cyclic', 'payload']);
/** Python's own words: as a name, each makes the generated code a syntax error. */
const KEYWORDS = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '),
);
/**
 * Input functions and the bytes that make them stop early, so that nothing after reaches memory.
 * `read` takes every byte; naming it says so on the card.
 */
const STOPPERS: Record<string, { bytes: number[]; verb: string }> = {
  scanf: { bytes: [0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20], verb: 'หยุดอ่าน' },
  gets: { bytes: [0x0a], verb: 'หยุดอ่าน' },
  fgets: { bytes: [0x0a], verb: 'หยุดอ่าน' },
  strcpy: { bytes: [0x00], verb: 'หยุดคัดลอก' },
  read: { bytes: [], verb: 'หยุดอ่าน' },
};
const BADCHARS_HELP = `ใส่ byte เป็น hex เช่น 00 0a หรือชื่อ ${Object.keys(STOPPERS).join(', ')}`;
/** Bytes in one row of the stack view: a 64-bit word unless the fence says `word=4`. */
const WORDS = ['4', '8'];
const ESCAPES: Record<string, number> = { n: 0x0a, r: 0x0d, t: 0x09, '0': 0x00, '\\': 0x5c, '"': 0x22, "'": 0x27 };
const PLAIN: Record<string, RegExp> = { '"': /[^\\"]+/y, "'": /[^\\']+/y };
const PIECE_HELP = 'เขียนท่อนเป็น "A" * 32, 48 31 c0, p64(ชื่อ), cyclic(40) หรือ ชื่อ[24]';
const VIEWS = [
  ['pieces', 'ท่อน'],
  ['stack', 'บน stack'],
  ['code', 'pwntools'],
] as const;
/** Narrowest a ribbon segment may get, in rem: room for a short expression such as p64(win). */
const SEGMENT_REM = 5;
const TAIL_REM = 3;
/** Byte entries one row of the piece list shows before it is cut. */
const MAX_ENTRIES = 12;
/** Comments in the generated code line up, unless one long line would push them all off screen. */
const MAX_ALIGN = 44;

/** undefined: the value is only known while the exploit runs. */
type Value = bigint | undefined;

interface Cursor {
  text: string;
  pos: number;
  line: number;
}
interface Scope {
  constants: Map<string, Value>;
  /** Names used without a definition: leaks and variables the exploit fills in itself. */
  runtime: Set<string>;
}
interface Atom {
  /** One repetition; missing when the bytes are only known at run time. */
  unit?: number[];
  size: number;
  /** The piece as Python. */
  code: string;
  /** Goes into the comment of the generated line. */
  remark?: string;
}
interface Piece extends Atom {
  index: number;
  /** The expression as the author wrote it. */
  expr: string;
  repeat: number;
  offset: number;
  length: number;
  note: string;
  color?: string;
  bad: boolean;
}
interface Mark {
  offset: number;
  label: string;
}
interface Rule {
  /** A key of STOPPERS, or '' for bytes listed as hex. */
  by: string;
  bytes: Set<number>;
  /** Offsets of the payload bytes that break the rule, in order. */
  hits: number[];
}
interface Payload {
  title: string;
  into: string;
  /** `name = value` lines, as Python. */
  constants: string[];
  runtime: string[];
  pieces: Piece[];
  marks: Mark[];
  /** Unknown bytes are 0 here; `owner[i].unit` tells whether byte i is known. */
  bytes: Uint8Array;
  owner: Piece[];
  known: boolean;
  /** One per input function named in `badchars:`, plus one for all bytes listed as hex. */
  rules: Rule[];
  /** Offsets of bytes the target cannot take, under any rule. */
  bad: Set<number>;
}

function fail(cur: Cursor, message: string): never {
  throw new BlockError(cur.line, message);
}

/** Reads a sticky pattern at the cursor and moves past it. */
function take(cur: Cursor, pattern: RegExp) {
  pattern.lastIndex = cur.pos;
  const match = pattern.exec(cur.text);
  if (match) cur.pos = pattern.lastIndex;
  return match;
}

const rest = (cur: Cursor) => cur.text.slice(cur.pos).trim();
const uncommented = (text: string) => text.replace(/(^|\s)\/\/.*$/, '').trim();
const hex2 = (byte: number) => byte.toString(16).padStart(2, '0');
const at = (offset: number) => `+0x${hex2(offset)}`;

/** A name the generated Python can hold: none it uses itself, and no word of the language. */
function usable(cur: Cursor, name: string): string {
  if (RESERVED.has(name)) fail(cur, `ชื่อ ${name} ชนกับชื่อที่โค้ด pwntools ใช้ ตั้งชื่ออื่น`);
  if (KEYWORDS.has(name)) fail(cur, `${name} เป็นคำสงวนของ Python ใช้เป็นชื่อไม่ได้ ตั้งชื่ออื่น`);
  return name;
}

/** A number, a name, or a parenthesised sum, with an optional minus in front. */
function operand(cur: Cursor, scope: Scope): Value {
  if (take(cur, /\s*-/y)) {
    const value = operand(cur, scope);
    return value === undefined ? undefined : -value;
  }
  if (take(cur, /\s*\(/y)) {
    const value = sum(cur, scope);
    if (!take(cur, /\s*\)/y)) fail(cur, 'วงเล็บไม่ปิด เติม ) ให้ครบ');
    return value;
  }
  // No leading zeros and no digit separators: the text is copied into Python as written.
  const number = take(cur, /\s*(0x[0-9a-f]+|0|[1-9]\d*)(?!\w)/iy);
  if (number) return BigInt(number[1]);
  const name = take(cur, /\s*([A-Za-z_]\w*)/y);
  if (!name) {
    const seen = rest(cur);
    fail(cur, `${seen ? `ไม่เข้าใจ "${seen}"` : 'ยังไม่ได้ใส่ค่า'} ตรงนี้ต้องเป็นตัวเลขเช่น 40 หรือ 0x401136 หรือชื่อค่าคงที่`);
  }
  if (!scope.constants.has(name[1])) scope.runtime.add(usable(cur, name[1]));
  return scope.constants.get(name[1]);
}

function sum(cur: Cursor, scope: Scope): Value {
  let total = operand(cur, scope);
  for (let sign; (sign = take(cur, /\s*([+-])/y)); ) {
    const right = operand(cur, scope);
    total = total === undefined || right === undefined ? undefined : sign[1] === '+' ? total + right : total - right;
  }
  return total;
}

/** A length or an offset. The drawing depends on it, so it cannot wait for run time. */
function count(value: Value, cur: Cursor, what: string): number {
  if (value === undefined) fail(cur, `${what} ต้องรู้ค่าตอนนี้ กำหนดชื่อที่ใช้ไว้ด้านบนก่อน เช่น offset = 40`);
  if (value < 0n || value > BigInt(MAX_SIZE)) fail(cur, `${what} ต้องอยู่ระหว่าง 0 ถึง ${MAX_SIZE}`);
  return Number(value);
}

/** The bytes of "…" or '…' from the opening quote on. Characters outside ASCII count as their UTF-8 bytes. */
function stringBytes(cur: Cursor): number[] {
  const quote = cur.text[cur.pos++];
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (;;) {
    const plain = take(cur, PLAIN[quote]);
    if (plain) bytes.push(...encoder.encode(plain[0]));
    const hex = take(cur, /\\x([0-9a-f]{2})/iy);
    const escape = hex ? undefined : take(cur, /\\([nrt0\\"'])/y);
    if (hex) bytes.push(parseInt(hex[1], 16));
    else if (escape) bytes.push(ESCAPES[escape[1]]);
    else if (cur.text[cur.pos] === quote) break;
    else if (cur.pos >= cur.text.length) fail(cur, `string ไม่ปิด เติม ${quote} ปิดท้าย`);
    else fail(cur, `ไม่รู้จัก ${cur.text.slice(cur.pos, cur.pos + 2)} ใน string ใช้ได้: \\xNN \\n \\r \\t \\0 \\\\ \\"`);
  }
  cur.pos++;
  return bytes;
}

/** The bytes as a Python literal. `shell` also avoids ', so the literal can sit inside a quoted sh argument. */
function pyBytes(bytes: number[], shell = false): string {
  const named: Record<number, string> = { 0x0a: '\\n', 0x0d: '\\r', 0x09: '\\t', 0x5c: '\\\\', 0x22: '\\"' };
  const text = bytes.map((byte) => {
    if (named[byte]) return named[byte];
    return byte < 0x20 || byte > 0x7e || (shell && byte === 0x27) ? `\\x${hex2(byte)}` : String.fromCharCode(byte);
  });
  return `b"${text.join('')}"`;
}

/**
 * pwntools `cyclic(n)`: the start of the de Bruijn sequence over a-z in which every 4 bytes
 * appear once, built from Lyndon words in the usual recursive way.
 */
function cyclic(length: number): number[] {
  const letters = 26;
  const order = 4;
  const word = new Array<number>(letters * order).fill(0);
  const out: number[] = [];
  const extend = (position: number, period: number) => {
    if (out.length >= length) return;
    if (position > order) {
      if (order % period === 0) for (let i = 1; i <= period && out.length < length; i++) out.push(0x61 + word[i]);
      return;
    }
    word[position] = word[position - period];
    extend(position + 1, period);
    for (let letter = word[position - period] + 1; letter < letters && out.length < length; letter++) {
      word[position] = letter;
      extend(position + 1, position);
    }
  };
  extend(1, 1);
  return out;
}

/** `p64(…)` or `cyclic(…)`, from just after the opening parenthesis. */
function call(cur: Cursor, scope: Scope, name: string): Atom {
  const size = own(WIDTHS, name);
  if (name !== 'cyclic' && size === undefined) fail(cur, `ไม่รู้จัก ${name}() ใช้ได้: p8 p16 p32 p64 cyclic`);
  const from = cur.pos;
  const value = sum(cur, scope);
  const inner = cur.text.slice(from, cur.pos).trim();
  if (!take(cur, /\s*\)/y)) fail(cur, `วงเล็บของ ${name}( ไม่ปิด เติม )`);

  // Not one of the widths: cyclic, the one other name let through above.
  if (size === undefined) {
    const length = count(value, cur, 'ความยาวใน cyclic()');
    return { unit: cyclic(length), size: length, code: `cyclic(${inner})` };
  }
  if (value === undefined) return { size, code: `${name}(${inner})` };
  const bits = BigInt(size * 8);
  if (value >= 1n << bits || value < -(1n << (bits - 1n))) {
    fail(cur, `ค่า ${value < 0n ? '-' : ''}0x${(value < 0n ? -value : value).toString(16)} ใส่ใน ${size} byte ไม่พอ ใช้ p ที่ใหญ่กว่านี้หรือแก้ค่า`);
  }
  const unsigned = BigInt.asUintN(size * 8, value);
  const unit = Array.from({ length: size }, (_, i) => Number((unsigned >> BigInt(i * 8)) & 0xffn));
  // pwntools packs unsigned by default; masking gives the two's complement bytes on every version.
  const code = value < 0n ? `${name}((${inner}) & 0x${((1n << bits) - 1n).toString(16)})` : `${name}(${inner})`;
  return { unit, size, code };
}

function atom(cur: Cursor, scope: Scope): Atom {
  if (take(cur, /\s*b?(?=["'])/y)) {
    const unit = stringBytes(cur);
    return { unit, size: unit.length, code: pyBytes(unit) };
  }
  const start = cur.pos;
  const word = take(cur, /\s*(\w+)/y);
  if (!word) fail(cur, `ไม่เข้าใจ "${rest(cur)}" ${PIECE_HELP}`);
  if (take(cur, /\(/y)) return call(cur, scope, word[1]);
  if (take(cur, /\[/y)) {
    const name = word[1];
    if (!/^[A-Za-z_]/.test(name)) fail(cur, `"${name}" ใช้เป็นชื่อตัวแปรไม่ได้ ชื่อต้องขึ้นต้นด้วยตัวอักษร`);
    usable(cur, name);
    if (scope.constants.has(name)) fail(cur, `${name} เป็นตัวเลขอยู่แล้ว ใช้ p64(${name}) แทน`);
    const size = count(sum(cur, scope), cur, `ความยาวของ ${name}`);
    if (!take(cur, /\s*\]/y)) fail(cur, `เขียนแบบ ${name}[24] โดยเลขในวงเล็บคือจำนวน byte`);
    scope.runtime.add(name);
    return { size, code: name, remark: `${size} byte` };
  }

  cur.pos = start;
  const unit: number[] = [];
  for (let byte; (byte = take(cur, /\s*([0-9a-f]{2})(?!\w)/iy)); ) unit.push(parseInt(byte[1], 16));
  if (!unit.length) {
    const hint = /^(?:[0-9a-f]{2}){2,}$/i.test(word[1]) ? 'เขียน byte ทีละคู่คั่นด้วยเว้นวรรค เช่น de ad be ef' : PIECE_HELP;
    fail(cur, `ไม่เข้าใจ "${word[1]}" ${hint}`);
  }
  return { unit, size: unit.length, code: pyBytes(unit) };
}

/** One piece line: `expression * n | note #colour`. */
function piece(cur: Cursor, scope: Scope, index: number, offset: number): Piece {
  const start = cur.pos;
  const one = atom(cur, scope);
  let repeat = 1;
  let code = one.code;
  if (take(cur, /\s*\*/y)) {
    // One operand, not a sum: in Python `"A" * 4 + 4` does not mean `"A" * 8` either.
    const from = cur.pos;
    repeat = count(operand(cur, scope), cur, 'จำนวนซ้ำหลัง *');
    code += ` * ${cur.text.slice(from, cur.pos).trim()}`;
  }
  const expr = cur.text.slice(start, cur.pos).trim();
  const length = one.size * repeat;
  if (!length) fail(cur, 'ท่อนนี้ยาว 0 byte ลบออกหรือใส่ความยาว');
  if (offset + length > MAX_SIZE) fail(cur, `payload ยาวเกิน ${MAX_SIZE} byte`);

  const after = rest(cur);
  let tail: { text: string; color?: string } = { text: '' };
  if (after.startsWith('|')) tail = takeColor(after.slice(1));
  else if (after && !after.startsWith('//')) {
    // Without a note only a colour may follow the expression.
    tail = takeColor(` ${after}`);
    if (tail.text || !tail.color) fail(cur, `ไม่เข้าใจ "${after}" หนึ่งบรรทัดเขียนได้หนึ่งท่อน ตามด้วย | คำอธิบาย`);
  }
  return { ...one, index, expr, code, repeat, offset, length, note: tail.text.trim(), color: tail.color, bad: false };
}

function badchars(cur: Cursor, rules: Rule[]) {
  const words = uncommented(cur.text.slice(cur.pos)).split(/[\s,]+/).filter(Boolean);
  if (!words.length) fail(cur, `badchars: ${BADCHARS_HELP}`);
  for (const word of words) {
    const hex = /^(?:0x|\\x)?([0-9a-f]{2})$/i.exec(word);
    const name = word.toLowerCase();
    const bytes = hex ? [parseInt(hex[1], 16)] : own(STOPPERS, name)?.bytes;
    if (!bytes) fail(cur, `ไม่รู้จัก "${word}" ${BADCHARS_HELP}`);
    const by = hex ? '' : name;
    let rule = rules.find((known) => known.by === by);
    if (!rule) rules.push((rule = { by, bytes: new Set(), hits: [] }));
    for (const byte of bytes) rule.bytes.add(byte);
  }
}

function parse(source: string): Payload {
  const scope: Scope = { constants: new Map(), runtime: new Set() };
  const rules: Rule[] = [];
  const constants: string[] = [];
  const pieces: Piece[] = [];
  const marks: Mark[] = [];
  let title = '';
  let into = '';
  let total = 0;

  for (const [index, text] of source.split('\n').entries()) {
    if (/^\s*(\/\/|$)/.test(text)) continue;
    const cur: Cursor = { text, pos: 0, line: index + 1 };
    const key = take(cur, /\s*(title|badchars|mark|into)\s*:/iy)?.[1].toLowerCase();
    const constant = key ? undefined : take(cur, /\s*([A-Za-z_]\w*)\s*=(?!=)/y)?.[1];

    if (key === 'title') title = rest(cur);
    else if (key === 'badchars') badchars(cur, rules);
    else if (key === 'into') {
      into = uncommented(rest(cur));
      if (!into) fail(cur, 'into: ใส่ id ของ memory ที่จะให้ลอง เช่น into: ret2win');
    } else if (key === 'mark') {
      const offset = count(sum(cur, scope), cur, 'offset ของ mark');
      const label = take(cur, /\s*=/y) && uncommented(rest(cur));
      if (!label) fail(cur, 'เขียนแบบ mark: 40 = return address');
      marks.push({ offset, label });
    } else if (constant) {
      usable(cur, constant);
      const from = cur.pos;
      const value = sum(cur, scope);
      const written = cur.text.slice(from, cur.pos).trim();
      if (uncommented(rest(cur))) fail(cur, `ไม่เข้าใจ "${rest(cur)}" ค่าคงที่เขียนได้แค่ตัวเลข ชื่อ + - และวงเล็บ`);
      if (scope.constants.has(constant)) fail(cur, `กำหนด ${constant} ไปแล้ว ใช้ชื่ออื่น`);
      // The generated code puts constants first; a later definition would change what an earlier piece means.
      if (scope.runtime.has(constant)) fail(cur, `${constant} ถูกใช้ก่อนกำหนดค่า ย้ายบรรทัดนี้ขึ้นไปไว้ก่อนบรรทัดที่ใช้`);
      scope.constants.set(constant, value);
      constants.push(`${constant} = ${written}`);
    } else if (/^\s*[A-Za-z_]\w*\s*:/.test(text)) {
      fail(cur, `ไม่รู้จักหัวข้อ "${text.trim().split(':')[0].trim()}" ใช้ได้: title, badchars, mark, into`);
    } else {
      pieces.push(piece(cur, scope, pieces.length, total));
      total += pieces[pieces.length - 1].length;
    }
  }
  if (!pieces.length) throw new BlockError(0, 'ยังไม่มีท่อนของ payload เขียนเช่น "A" * 40');

  const bytes = new Uint8Array(total);
  const owner: Piece[] = [];
  for (const one of pieces) {
    for (let i = 0; i < one.length; i++) {
      if (one.unit) bytes[one.offset + i] = one.unit[i % one.size];
      owner.push(one);
    }
  }

  const bad = new Set<number>();
  for (const rule of rules) {
    // A byte nobody knows yet cannot be checked.
    rule.hits = owner.flatMap((one, offset) => (one.unit && rule.bytes.has(bytes[offset]) ? [offset] : []));
    for (const offset of rule.hits) {
      bad.add(offset);
      owner[offset].bad = true;
    }
  }

  const known = pieces.every((one) => one.unit);
  return { title, into, constants, runtime: [...scope.runtime], pieces, marks, bytes, owner, known, rules, bad };
}

interface CodeLine {
  code: string;
  /** `# …` with the spaces that line it up, or empty. */
  comment: string;
  /** The piece on this line holds a byte the target cannot take. */
  bad: boolean;
}

/** The Python that builds the payload: constants first, then one line per piece with its note as the comment. */
function python(p: Payload): CodeLine[] {
  const lines: CodeLine[] = p.constants.map((code) => ({ code, comment: '', bad: false }));
  if (p.runtime.length) lines.push({ code: '', comment: `# ต้องหาค่าตอนรันก่อน: ${p.runtime.join(', ')}`, bad: false });
  if (lines.length) lines.push({ code: '', comment: '', bad: false });

  const built = p.pieces.map((piece, i) => `payload ${i ? '+=' : ' ='} ${piece.code}`);
  const width = Math.max(0, ...built.map((code) => code.length).filter((length) => length <= MAX_ALIGN));
  p.pieces.forEach((piece, i) => {
    const note = piece.note && piece.remark ? `${piece.note} (${piece.remark})` : piece.note || piece.remark;
    const gap = ' '.repeat(Math.max(0, width - built[i].length) + 2);
    lines.push({ code: built[i], comment: note ? `${gap}# ${note}` : '', bad: piece.bad });
  });
  return lines;
}

function pythonText(p: Payload): string {
  return python(p)
    .map((line) => line.code + line.comment)
    .join('\n');
}

/** A shell command that prints the bytes, for `./chall < <(…)` or a pipe. Only for a payload with no unknown byte. */
function oneLiner(p: Payload): string {
  const parts = p.pieces.map((piece) => pyBytes(piece.unit as number[], true) + (piece.repeat > 1 ? `*${piece.repeat}` : ''));
  return `python3 -c 'import sys; sys.stdout.buffer.write(${parts.join(' + ')})'`;
}

/**
 * The payload as one bar. A CSS grid with a line at every piece boundary and every mark:
 * columns are proportional to their bytes but never narrower than readable, and because marks
 * and offsets sit on the same grid lines as the segments they stay exact after that distortion.
 */
function ribbon(p: Payload): Hast {
  const span = Math.max(p.bytes.length, ...p.marks.map((mark) => mark.offset));
  const ends = p.pieces.map((piece) => piece.offset + piece.length);
  const stops = [...new Set([0, span, ...ends, ...p.marks.map((mark) => mark.offset)])].sort((a, b) => a - b);
  const lineAt = (offset: number) => stops.indexOf(offset) + 1;

  const narrowest = stops.slice(1).map((_, i) => {
    // No owner: the unwritten room between the end of the payload and a mark beyond it.
    const piece = p.owner[stops[i]] as Piece | undefined;
    const shares = piece ? lineAt(piece.offset + piece.length) - lineAt(piece.offset) : stops.length - lineAt(p.bytes.length);
    return (piece ? SEGMENT_REM : TAIL_REM) / shares;
  });
  const columns = narrowest.map((rem, i) => `minmax(${+rem.toFixed(3)}rem, ${stops[i + 1] - stops[i]}fr)`);

  // Where a mark ends up, 0..1 across the ribbon. On a wide card that follows the bytes, on a phone
  // every column is at its narrowest; halfway between the two is a fair guess for both.
  const narrowestTotal = narrowest.reduce((a, b) => a + b);
  const across = (mark: Mark) =>
    (mark.offset / span + narrowest.slice(0, lineAt(mark.offset) - 1).reduce((a, b) => a + b, 0) / narrowestTotal) / 2;
  // Every label has a lane of its own, so no two can overlap whatever the widths turn out to be.
  // A mark in the second half puts its label to the left of its tick, where there is room. Within
  // each side the outermost mark takes the top lane, which keeps ticks from crossing labels.
  const left = p.marks.filter((mark) => across(mark) > 0.5).sort((a, b) => b.offset - a.offset);
  const right = p.marks.filter((mark) => across(mark) <= 0.5).sort((a, b) => a.offset - b.offset);
  const lanes = p.marks.length;
  const marks = [...left, ...right].map((mark, lane) => {
    const line = lineAt(mark.offset);
    const side = lane < left.length ? 'end' : 'start';
    const columnsOf = side === 'end' ? `1 / ${lanes + 1} / ${line}` : `${line} / ${lanes + 1} / -1`;
    return h(
      'span',
      { className: ['pl-mark'], dataSide: side, style: `grid-area: ${lane + 1} / ${columnsOf}` },
      // The title is for a label too long for the room beside its tick.
      h(
        'span',
        { className: ['pl-mark-label'], title: `${mark.label} ${at(mark.offset)}` },
        mark.label,
        h('span', { className: ['pl-mark-off'] }, at(mark.offset)),
      ),
    );
  });

  const segments = p.pieces.map((piece) =>
    h(
      'span',
      {
        className: ['pl-seg'],
        dataPiece: piece.index,
        dataColor: piece.color,
        dataBad: piece.bad,
        style: `grid-area: ${lanes + 1} / ${lineAt(piece.offset)} / auto / ${lineAt(piece.offset + piece.length)}`,
      },
      h('span', { className: ['pl-seg-expr'] }, piece.expr),
      // The flag leads, so a narrow segment cuts the text and not the warning.
      h('span', { className: ['pl-seg-len'] }, piece.bad && h('b', { className: ['pl-flag'], title: 'มี byte ต้องห้าม' }, '!'), `${piece.length} byte`),
    ),
  );
  const tail =
    span > p.bytes.length &&
    h('span', { className: ['pl-tail'], style: `grid-area: ${lanes + 1} / ${lineAt(p.bytes.length)} / auto / -1` }, 'ยังไม่ได้เขียน');

  const joints = [0, ...ends].map((offset) => {
    const line = lineAt(offset);
    // The last grid line has no column after it, so the offset of the very end hangs from the column before.
    const last = line === stops.length;
    return h(
      'span',
      { className: ['pl-off'], dataAt: offset === 0 ? 'start' : last ? 'end' : undefined, style: `grid-area: ${lanes + 2} / ${last ? line - 1 : line}` },
      at(offset),
    );
  });

  const template = `${'1.5rem '.repeat(lanes)}auto auto / ${columns.join(' ')}`;
  return h(
    'div',
    { className: ['pl-ribbon-scroll'], ...scrollable('ท่อนของ payload ตามลำดับ') },
    // Marks come after the segments so that their ticks are painted over them. The page search
    // skips the ribbon: the rows below it say the same in words.
    h('div', { className: ['pl-ribbon'], style: `grid-template: ${template}`, dataPagefindIgnore: true }, segments, tail, marks, joints),
  );
}

/** `41 ×32`: three or more equal bytes are written once, and a long piece is cut short. */
function compressed(p: Payload, piece: Piece): Child[] {
  if (!piece.unit) {
    return [h('span', { className: ['pl-byte'] }, '??'), piece.length > 1 && h('span', { className: ['pl-times'] }, `×${piece.length}`)];
  }
  const out: Child[] = [];
  const end = piece.offset + piece.length;
  let offset = piece.offset;
  for (let entries = 0; offset < end && entries < MAX_ENTRIES; entries++) {
    let run = 1;
    while (offset + run < end && p.bytes[offset + run] === p.bytes[offset]) run++;
    if (run < 3) run = 1;
    out.push(
      h('span', { className: ['pl-byte'], dataBad: p.bad.has(offset) }, hex2(p.bytes[offset])),
      run > 1 && h('span', { className: ['pl-times'] }, `×${run}`),
    );
    offset += run;
  }
  if (offset < end) out.push(h('span', { className: ['pl-dim'] }, `… อีก ${end - offset} byte`));
  return out;
}

function pieceList(p: Payload): Hast {
  return h(
    'ul',
    { className: ['pl-rows'] },
    p.pieces.map((piece) =>
      h(
        'li',
        { dataPiece: piece.index, dataColor: piece.color },
        h(
          'span',
          { className: ['pl-r-off'] },
          at(piece.offset),
          h('span', { className: ['pl-dim'] }, piece.length > 1 ? `${piece.offset}..${piece.offset + piece.length - 1}` : `${piece.offset}`),
        ),
        h('code', { className: ['pl-r-expr'] }, piece.expr),
        // `41 ×32` is no use as a search result.
        h('span', { className: ['pl-r-bytes'], dataPagefindIgnore: true }, compressed(p, piece)),
        h('span', { className: ['pl-r-len'] }, `${piece.length} byte`),
        h('span', { className: ['pl-r-note'] }, inline(piece.note)),
      ),
    ),
  );
}

/** One word of 8 or 4 bytes as gdb's `x/gx` or `x/wx` would print it. `key` is equal for rows that look the same. */
function stackRow(p: Payload, offset: number, word: number): { key: string; node: Hast } {
  const owners = new Set<Piece>();
  let text = '';
  const cells = Array.from({ length: word }, (_, i) => {
    const piece = p.owner[offset + i] as Piece | undefined;
    const value = !piece ? '··' : piece.unit ? hex2(p.bytes[offset + i]) : '??';
    if (piece) owners.add(piece);
    text += value;
    return h(
      'span',
      { className: ['pl-sbyte'], dataPiece: piece?.index, dataColor: piece?.color, dataBad: p.bad.has(offset + i), dataNone: !piece },
      value,
    );
  });
  const whole = offset + word <= p.bytes.length;
  const value = !whole
    ? ''
    : [...owners].every((piece) => piece.unit)
      ? `0x${[...p.bytes.subarray(offset, offset + word)].reverse().map(hex2).join('')}`
      : '??';
  const marks = p.marks.filter((mark) => mark.offset >= offset && mark.offset < offset + word);

  const node = h(
    'div',
    { className: ['pl-srow'] },
    h('span', { className: ['pl-soff'] }, at(offset)),
    h('span', { className: ['pl-sbytes'] }, cells),
    h(
      'span',
      { className: ['pl-smeta'] },
      h('span', { className: ['pl-sq'] }, value),
      h(
        'span',
        { className: ['pl-sown'] },
        [...owners].map((piece) => h('span', { className: ['pl-chip'], dataPiece: piece.index, dataColor: piece.color }, piece.expr)),
        marks.map((mark) => h('span', { className: ['pl-chip', 'pl-chip-mark'] }, mark.label, mark.offset > offset && ` ${at(mark.offset)}`)),
      ),
    ),
  );
  // A row that carries a mark is never folded away.
  return { key: marks.length ? `mark ${offset}` : `${text} ${[...owners].map((piece) => piece.index)}`, node };
}

function stack(p: Payload, word: number): Hast {
  // A mark past the end still gets its row, drawn as bytes nobody has written yet.
  const end = Math.max(p.bytes.length, ...p.marks.map((mark) => mark.offset + 1));
  const rows = Array.from({ length: Math.ceil(end / word) }, (_, i) => stackRow(p, i * word, word));
  const out: Hast[] = [];
  for (let i = 0; i < rows.length; ) {
    let run = 1;
    while (i + run < rows.length && rows[i + run].key === rows[i].key) run++;
    out.push(rows[i].node);
    // One repeated row is shown as it is: the line saying so would be no shorter.
    if (run === 2) out.push(rows[i + 1].node);
    if (run > 2) {
      out.push(
        h(
          'div',
          { className: ['pl-srepeat'] },
          `… ซ้ำอีก ${run - 1} แถว `,
          h('span', { className: ['pl-dim'] }, `${at((i + 1) * word)} ถึง ${at((i + run - 1) * word)}`),
        ),
      );
    }
    i += run;
  }
  // Rows of hex bytes are no use as a search result.
  return h('div', { className: ['pl-stack'], dataPagefindIgnore: true }, out);
}

/** One line per badchars rule: where it first breaks, or that it holds. */
function findings(p: Payload): Hast | false {
  if (!p.rules.length) return false;
  const items = p.rules.map(({ by, bytes, hits }) => {
    if (!hits.length) {
      if (by && !bytes.size) return h('li', {}, `${by} รับได้ทุก byte ไม่มี byte ไหนทำให้หยุดกลางทาง`);
      const listed = [...bytes].map((byte) => `0x${hex2(byte)}`).join(' ');
      return h('li', {}, by ? `ไม่มี byte ที่ทำให้ ${by} ${STOPPERS[by].verb}กลางทาง` : `ไม่มี byte ต้องห้าม ${listed}`);
    }
    // For an input function only the first one matters: nothing after it arrives.
    const where = `byte 0x${hex2(p.bytes[hits[0]])} ตำแหน่ง ${at(hits[0])}`;
    return h(
      'li',
      { dataLevel: 'bad' },
      by ? `${by} จะ${STOPPERS[by].verb}ที่ ${where}` : `${where} เป็น byte ต้องห้าม`,
      ' ในท่อน ',
      h('code', {}, p.owner[hits[0]].expr),
      hits.length > 1 && ` และยังมี byte แบบนี้อีก ${hits.length - 1} ตัว`,
    );
  });
  return h('ul', { className: ['pl-notes'] }, items, !p.known && h('li', {}, 'byte ที่ยังไม่รู้ค่า (??) ตรวจไม่ได้'));
}

export function render(source: string, meta: Meta): Hast {
  const word = meta.options.word ?? '8';
  if (!WORDS.includes(word)) throw new BlockError(0, 'word ใส่ได้แค่ 4 หรือ 8 คือจำนวน byte ต่อแถวในมุมมอง stack เช่น word=4 สำหรับโปรแกรม 32-bit');
  const p = parse(source);
  const total = p.bytes.length;
  const code = pythonText(p);

  const tabs = h(
    'div',
    { className: ['pl-tabs'], role: 'group', ariaLabel: 'มุมมองของ payload' },
    VIEWS.map(([view, label], i) => h('button', { type: 'button', className: ['pl-tab'], dataView: view, ariaPressed: String(i === 0) }, label)),
  );
  // Not data-panel: the navbar closes every [data-panel] on the page at each click.
  const view = (name: string, ...body: Child[]) => h('div', { className: ['pl-view'], dataPlPanel: name }, body);

  return card(
    {
      kind: 'payload',
      title: p.title || meta.title || 'Payload',
      actions: [
        h('span', { className: ['pl-total'] }, `${total} byte (0x${total.toString(16)})`),
        copyButton(code, 'คัดลอก pwntools'),
        p.known && copyButton(oneLiner(p), 'คัดลอก one-liner'),
        p.known &&
          p.into &&
          h('button', { type: 'button', className: ['blk-btn'], dataFill: p.into, dataBytes: [...p.bytes].map(hex2).join('') }, 'ลองใส่ใน memory'),
      ],
      props: { dataView: VIEWS[0][0] },
    },
    tabs,
    findings(p),
    view('pieces', ribbon(p), pieceList(p)),
    view('stack', h('p', { className: ['pl-hint'] }, `แถวละ ${word} byte เรียงจาก address ต่ำไปสูง ค่าทางขวาอ่านแบบ little endian`), stack(p, Number(word))),
    view(
      'code',
      h('div', { className: ['pl-code-bar'] }, copyButton(code, 'คัดลอก')),
      h(
        'pre',
        { className: ['pl-code'], ...scrollable('โค้ด pwntools') },
        h(
          'code',
          {},
          python(p).flatMap((line, i) => [
            i > 0 && '\n',
            h('span', { className: ['pl-line'], dataBad: line.bad }, line.code),
            line.comment && h('span', { className: ['pl-comment'] }, line.comment),
          ]),
        ),
      ),
    ),
  );
}

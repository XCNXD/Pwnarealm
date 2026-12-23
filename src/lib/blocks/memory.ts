/**
 * The text of a ```memory fence, read into the states that <pwn-memory> (src/scripts/memory-viz.ts)
 * animates:
 *
 *   id: bof                          optional name, for links like [see](#bof:2)
 *   title: Stack ของ main()          optional heading
 *   caption: ก่อนรับ input             optional text for the starting state
 *   code: above                      link the code block right above: steps light up its lines
 *   line: 4                          the code line(s) of the starting state (3-5 and 3, 7 work too)
 *   [Stack]                          optional group; `[Memory] bytes` draws one box per byte
 *   buf | 00 00 00 00 | note  <- rsp #dim
 *   ret | 0x401176
 *   frame: main() = buf .. ret       a bracket beside those rows
 *   fd -> chunk B #blue              an arrow from one cell to another (also inside a step)
 *   --- พิมพ์เกิน                      each `---` line starts a step and is its caption
 *   line: 5
 *   buf .. ret = 41 41 41 41 #red    set a range of cells
 *   ret = 0x401136 | note #green     set one cell
 *   ret #none                        change only the colour (#hidden collapses the cell)
 *   rsp -> ret                       move a pointer (`rsp -> none` hides it)
 *   fd -> none                       remove the arrow that starts at the cell `fd`
 *
 * With `input:` instead of steps the diagram is a playground: the reader types, and the bytes
 * pour into the cells the way the chosen function would write them.
 *
 *   input: buf .. ret | ลองพิมพ์ดู      the cells that take the input, in order, and the label of the field
 *   size: 32                         bytes that legitimately fit: gold up to here, red beyond
 *   via: scanf                       scanf (default), gets, fgets, strcpy or read
 *   start: AAAA                      text the field starts with (\xNN \n \r \t \0 \\ work as in the field)
 *   when: length > 32 | ล้นแล้ว #red   a message for the first condition that holds; also
 *   when: ret = 0x401136 | ...       `cell = number` (the cell read as little endian) and `cell changed`
 *
 * A row of hex bytes holds exactly those bytes. A `0x…` number is one 64-bit stack slot, 8 bytes
 * little endian, in the cell details and in a playground alike; a slot of another width is
 * written out as bytes.
 *
 * The build reads a fence with `parse` to report mistakes (src/lib/markdown/blocks.ts), and the
 * element reads its own text with it in the browser. So this module and what it imports must stay
 * free of node and of the DOM.
 */
import { BlockError, COLORS } from './shared.ts';

/** What may follow `#` at the end of a line. */
const KEYWORDS: readonly string[] = [...COLORS, 'none', 'hidden'];
/** No code block is longer than this; it keeps a typo such as `line: 1-99999999` from filling memory. */
const MAX_LINE = 9999;
const HEX_BYTE = /^[0-9a-f]{2}$/i;
/**
 * The bytes that end the input for each function. All but read() then append a NUL;
 * fgets alone also stores the byte it stopped at.
 */
export const STOPS = {
  scanf: [0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d],
  gets: [0x0a],
  fgets: [0x0a],
  strcpy: [0x00],
  read: [] as number[],
};
const ESCAPES: Record<string, number> = { n: 0x0a, r: 0x0d, t: 0x09, '0': 0x00, '\\': 0x5c };
const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '=': (a, b) => a === b,
};
const MIXED = 'ภาพที่มี input: ใส่ขั้น (---) ไม่ได้ เลือกอย่างใดอย่างหนึ่ง';

type Via = keyof typeof STOPS;

interface Token {
  text: string;
  color: string;
  /** The NUL that the playground's function put after the input. */
  nul?: boolean;
}
export interface CellState {
  tokens: Token[];
  note: string;
  color: string;
  /** Collapsed: a slot that is not on the stack yet, or was popped. */
  hidden: boolean;
}
interface Arrow {
  to: string;
  color: string;
}
export interface State {
  cells: Map<string, CellState>;
  /** Pointer name -> cell it points at, or null while hidden. */
  pointers: Map<string, string | null>;
  /** Cell an arrow starts at -> where it ends. */
  arrows: Map<string, Arrow>;
  /** 1-based lines of the linked code block that this state is about. */
  lines: number[];
}
export interface Frame {
  title: string;
  from: string;
  to: string;
}
export interface Group {
  title: string;
  bytes: boolean;
  cells: string[];
  frames: Frame[];
}
type Test =
  | { kind: 'length'; op: string; value: number }
  | { kind: 'equals'; cell: string; value: bigint }
  | { kind: 'changed'; cell: string };
interface Rule {
  test: Test;
  message: string;
  color: string;
}
/** One cell of a playground's range, with the bytes it holds before any input. */
interface RangeCell {
  label: string;
  bytes: number[];
}
export interface Input {
  label: string;
  via: Via;
  /** Bytes that fit without overflowing; Infinity when the diagram does not say. */
  size: number;
  start: string;
  cells: RangeCell[];
  rules: Rule[];
}
export interface Diagram {
  id: string;
  title: string;
  linksCode: boolean;
  groups: Group[];
  /** captions[i] describes states[i]; index 0 is the starting state. */
  captions: string[];
  states: State[];
  /** Set for a playground, which then has the starting state only. */
  input?: Input;
}
interface Poured {
  /** The bytes the function stored, its terminating NUL included. */
  written: number[];
  /** Index in `written` of that NUL; -1 when none was added. */
  nul: number;
  /** Input the function never stored: what follows the bytes it took. */
  cut: number[];
  /**
   * The part of `cut` that is still there afterwards. scanf leaves all of it in stdin, the byte
   * that stopped it included, and so does fgets, which stored its newline. gets has consumed the
   * newline; strcpy has copied the NUL it stopped at.
   */
  left: number[];
  /** Every cell after the write; its first `written` bytes are new. */
  cells: { label: string; bytes: number[]; written: number }[];
  /** Stored bytes that land past the last cell. */
  rest: number[];
  /** Index of the first rule that holds, -1 when none does. */
  rule: number;
}

/** Cut a trailing ` #red` off a line. */
function colorSuffix(text: string, line: number) {
  const found = /(?:^|\s)#([a-z]+)\s*$/i.exec(text);
  if (!found) return { text, color: undefined };
  const color = found[1].toLowerCase();
  if (!KEYWORDS.includes(color)) throw new BlockError(line, `ไม่รู้จัก #${color} (ใช้ได้: ${KEYWORDS.join(', ')})`);
  return { text: text.slice(0, found.index), color };
}

/** Split `a | b | c <- rsp, rbp #red` into its columns, pointers and colour keyword. */
function columns(text: string, line: number) {
  let rest = text;
  let color: string | undefined;
  let pointers: string[] = [];
  for (;;) {
    const cut = colorSuffix(rest, line);
    if (cut.color) {
      color = cut.color;
      rest = cut.text;
      continue;
    }
    const p = /(?:^|\s)<-\s*([^#|]+)$/.exec(rest);
    if (p) {
      pointers = p[1].split(',').map((s) => s.trim()).filter(Boolean);
      rest = rest.slice(0, p.index);
      continue;
    }
    break;
  }
  return { parts: rest.split('|').map((s) => s.trim()), color, pointers };
}

/** "3", "3-5" and "3, 7" as a list of line numbers; "none" is the empty list. */
function lineNumbers(text: string, line: number) {
  if (/^none$/i.test(text.trim())) return [];
  return text.split(',').flatMap((part) => {
    const m = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
    if (!m) throw new BlockError(line, 'line: ใส่เลขบรรทัด เช่น 5, 3-6 หรือ none');
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from > MAX_LINE || to > MAX_LINE) throw new BlockError(line, `line: ใส่เลขบรรทัดได้ไม่เกิน ${MAX_LINE}`);
    return Array.from({ length: Math.max(0, to - from) + 1 }, (_, i) => from + i);
  });
}

/**
 * Apply one line to a cell. A new value recolours only the tokens it changes, which is how a
 * byte row shows exactly which bytes a step wrote; a colour on its own paints the whole cell.
 */
function change(cell: CellState, value: string | undefined, note: string | undefined, color: string | undefined) {
  cell.hidden = color === 'hidden';
  const paint = color === undefined || color === 'none' || color === 'hidden' ? '' : color;
  if (value !== undefined) {
    cell.tokens = value
      .split(/\s+/)
      .filter(Boolean)
      .map((text, i) => ({ text, color: cell.tokens[i]?.text === text ? cell.tokens[i].color : paint }));
  } else if (color !== undefined && color !== 'hidden') {
    for (const token of cell.tokens) token.color = paint;
  }
  if (note !== undefined) cell.note = note;
  if (color !== undefined && color !== 'hidden') cell.color = paint;
}

export const hex = (byte: number) => byte.toString(16).padStart(2, '0');

/** A row of hex bytes as numbers; undefined for an empty value and for anything else. */
export function rowBytes(texts: string[]) {
  return texts.length && texts.every((text) => HEX_BYTE.test(text)) ? texts.map((text) => parseInt(text, 16)) : undefined;
}

/** The bytes a cell holds: a row of hex bytes as written, a `0x…` number as the 8 bytes of a stack slot. */
export function bytesOf(cell: CellState) {
  const texts = cell.tokens.map((t) => t.text);
  const row = rowBytes(texts);
  if (row) return row;
  const digits = /^0x([0-9a-f]{1,16})$/i.exec(texts[0] ?? '')?.[1];
  return digits?.padStart(16, '0').match(/../g)!.reverse().map((pair) => parseInt(pair, 16));
}

/**
 * What the text in a playground's field stands for: UTF-8, with \xNN \n \r \t \0 \\ escapes.
 * A backslash that starts none of them is a plain backslash, so a half-typed escape does not break anything.
 */
function inputBytes(text: string): number[] {
  const encoder = new TextEncoder();
  return text.split(/(\\x[0-9a-fA-F]{2}|\\[nrt0\\])/).flatMap((part, i) => {
    if (i % 2 === 0) return [...encoder.encode(part)];
    return [part[1] === 'x' ? parseInt(part.slice(2), 16) : ESCAPES[part[1]]];
  });
}

/** Bytes as text for the field: printable ASCII as it is, everything else as \xNN. */
export function inputText(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => (byte === 0x5c ? '\\\\' : byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : `\\x${hex(byte)}`)).join('');
}

/**
 * Write a line of input into a run of cells the way `via` would:
 *   scanf("%s")  skips leading whitespace, stops at the next whitespace, appends a NUL
 *   gets         stops at \n, appends a NUL
 *   fgets        stops after \n, which it stores, appends a NUL (its size limit is not modelled:
 *                the diagrams that use it show a limit larger than the buffer)
 *   strcpy       stops at a NUL, appends a NUL
 *   read         takes everything, appends nothing
 * Empty input writes nothing, and neither does scanf when it found no word.
 * In a rule, `length` counts the stored bytes without the NUL.
 */
export function pour(text: string, via: Via, cells: RangeCell[], rules: Rule[] = []): Poured {
  const typed = inputBytes(text);
  const stops = STOPS[via];
  let from = 0;
  if (via === 'scanf') while (stops.includes(typed[from])) from++;
  let to = typed.findIndex((byte, i) => i >= from && stops.includes(byte));
  if (to === -1) to = typed.length;
  else if (via === 'fgets') to++;
  const written = typed.slice(from, to);
  const length = written.length;
  const terminated = via !== 'read' && (length > 0 || (via !== 'scanf' && typed.length > 0));
  if (terminated) written.push(0);

  let at = 0;
  const after = cells.map(({ label, bytes }) => {
    const mine = written.slice(at, at + bytes.length);
    at += bytes.length;
    return { label, bytes: [...mine, ...bytes.slice(mine.length)], written: mine.length };
  });
  const holds = ({ test }: Rule) => {
    if (test.kind === 'length') return COMPARE[test.op](length, test.value);
    const k = cells.findIndex((cell) => cell.label === test.cell);
    if (test.kind === 'changed') return after[k].bytes.some((byte, i) => byte !== cells[k].bytes[i]);
    // The cell read as one little-endian number, the way the CPU loads it.
    return after[k].bytes.reduceRight((value, byte) => (value << 8n) | BigInt(byte), 0n) === test.value;
  };
  const cut = typed.slice(to);
  const keeps = via === 'scanf' || via === 'fgets';
  return { written, nul: terminated ? length : -1, cut, left: keeps ? cut : cut.slice(1), cells: after, rest: written.slice(at), rule: rules.findIndex(holds) };
}

/** `length > 32 | text #red`, `ret = 0x401136 | text` or `ret changed | text`. */
function ruleOf(text: string, line: number, range: RangeCell[], cells: Map<string, CellState>): Rule {
  const bar = text.indexOf('|');
  const condition = (bar === -1 ? text : text.slice(0, bar)).trim();
  const { text: message, color } = colorSuffix(bar === -1 ? '' : text.slice(bar + 1), line);
  const length = /^length\s*(>=|<=|>|<|=)\s*(\d+|0x[0-9a-f]+)$/i.exec(condition);
  const equals = /^(.+?)\s*=\s*(\d+|0x[0-9a-f]+)$/i.exec(condition);
  const changed = /^(.+?)\s+changed$/i.exec(condition);
  if (!message.trim() || !(length || equals || changed)) {
    throw new BlockError(line, 'when: เขียนเป็น length > 32, ช่อง = 0x401136 หรือ ช่อง changed แล้วตามด้วย | ข้อความ');
  }
  let test: Test;
  if (length) test = { kind: 'length', op: length[1], value: Number(length[2]) };
  else {
    const label = (equals ?? changed)![1];
    if (!cells.has(label)) throw new BlockError(line, `ไม่มีช่องชื่อ "${label}"`);
    if (!range.some((cell) => cell.label === label)) throw new BlockError(line, `when: ช่อง "${label}" ต้องอยู่ในช่วงของ input:`);
    test = equals ? { kind: 'equals', cell: label, value: BigInt(equals[2]) } : { kind: 'changed', cell: label };
  }
  // `none` and `hidden` say nothing about a message.
  return { test, message: message.trim(), color: color && color !== 'none' && color !== 'hidden' ? color : '' };
}

/** The playground lines of the header, read once every cell is known. */
function inputOf(
  options: { line: number; key: string; value: string }[],
  cells: Map<string, CellState>,
  span: (spec: string, line: number) => string[],
): Input {
  const main = options.find((option) => option.key === 'input');
  if (!main) throw new BlockError(options[0].line, `${options[0].key}: ต้องใช้คู่กับ input: ช่องแรก .. ช่องสุดท้าย`);
  const [range, ...label] = main.value.split('|');
  if (!range.trim()) throw new BlockError(main.line, 'input: เขียนเป็น input: ช่องแรก .. ช่องสุดท้าย | ข้อความ');
  const input: Input = {
    label: label.join('|').trim(),
    via: 'scanf',
    size: Infinity,
    start: '',
    cells: span(range.trim(), main.line).map((id) => {
      const cell = cells.get(id)!;
      const bytes = bytesOf(cell);
      if (cell.hidden) throw new BlockError(main.line, `ช่อง "${id}" อยู่ในช่วงของ input: เลยใส่ #hidden ไม่ได้`);
      if (!bytes) throw new BlockError(main.line, `ช่อง "${id}" ต้องมีค่าเป็น byte เช่น 00 00 หรือเลข 0x… ถึงจะรับ input ได้`);
      return { label: id, bytes };
    }),
    rules: [],
  };
  for (const { line, key, value } of options) {
    if (key === 'size') {
      if (!/^(\d+|0x[0-9a-f]+)$/i.test(value)) throw new BlockError(line, 'size: ใส่จำนวน byte เช่น size: 32');
      input.size = Number(value);
    } else if (key === 'via') {
      if (!Object.hasOwn(STOPS, value.toLowerCase())) throw new BlockError(line, `via: ใช้ได้แค่ ${Object.keys(STOPS).join(', ')}`);
      input.via = value.toLowerCase() as Via;
    } else if (key === 'start') {
      input.start = value;
    } else if (key === 'when') {
      input.rules.push(ruleOf(value, line, input.cells, cells));
    }
  }
  return input;
}

/** Throws a `BlockError` that names the line a mistake is on. */
export function parse(source: string): Diagram {
  const first: State = { cells: new Map(), pointers: new Map(), arrows: new Map(), lines: [] };
  const diagram: Diagram = { id: '', title: '', linksCode: false, groups: [], captions: [''], states: [first] };
  const groupOf = new Map<string, Group>();
  const frames: { line: number; title: string; from: string; to: string }[] = [];
  const options: { line: number; key: string; value: string }[] = [];
  let state = first;
  let inSteps = false;

  const cell = (label: string, line: number) => {
    const found = state.cells.get(label);
    if (!found) throw new BlockError(line, `ไม่มีช่องชื่อ "${label}"`);
    return found;
  };
  /** The labels a line names: one, or `first .. last` for every cell between them. */
  const span = (spec: string, line: number) => {
    const range = /^(.+?)\s\.\.\s(.+)$/.exec(spec);
    if (!range) {
      cell(spec.trim(), line);
      return [spec.trim()];
    }
    const cells = groupOf.get(range[1].trim())?.cells ?? [];
    const from = cells.indexOf(range[1].trim());
    const to = cells.indexOf(range[2].trim());
    if (from === -1 || to === -1) throw new BlockError(line, `ช่วง "${spec}" ต้องเป็นช่องที่อยู่ในกลุ่มเดียวกัน`);
    return cells.slice(Math.min(from, to), Math.max(from, to) + 1);
  };
  /** `a -> b`: an arrow between two cells when `a` is a cell, otherwise the pointer `a` moves. */
  const point = (name: string, rest: string, line: number) => {
    const { text, color } = colorSuffix(rest, line);
    const to = text.trim() === 'none' ? null : text.trim();
    if (to !== null) cell(to, line);
    // A register can be a cell and a pointer at once (`<- rsp`): the name then keeps moving the pointer.
    if (!state.cells.has(name) || state.pointers.has(name)) {
      if (/\s/.test(name)) throw new BlockError(line, `ไม่มีช่องชื่อ "${name}" (ชื่อตัวชี้ห้ามมีช่องว่าง)`);
      if (color !== undefined) throw new BlockError(line, 'ตัวชี้ใส่สีไม่ได้ สีใช้ได้กับลูกศรระหว่างช่อง');
      state.pointers.set(name, to);
      return;
    }
    if (color === 'hidden') throw new BlockError(line, `ลูกศรใช้ #hidden ไม่ได้ ลบลูกศรด้วย ${name} -> none`);
    if (to === null) state.arrows.delete(name);
    else state.arrows.set(name, { to, color: color === undefined || color === 'none' ? '' : color });
  };

  source.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const text = raw.trim();
    if (!text || text.startsWith('//')) return;

    const step = /^-{3,}\s*(.*)$/.exec(text);
    if (step) {
      if (options.some((option) => option.key === 'input')) throw new BlockError(line, MIXED);
      inSteps = true;
      state = {
        cells: new Map([...state.cells].map(([id, c]) => [id, { ...c, tokens: c.tokens.map((t) => ({ ...t })) }])),
        pointers: new Map(state.pointers),
        arrows: new Map(state.arrows),
        lines: state.lines,
      };
      diagram.states.push(state);
      diagram.captions.push(step[1]);
      return;
    }

    const codeLine = /^line:\s*(.*)$/i.exec(text);
    if (codeLine) {
      state.lines = lineNumbers(codeLine[1], line);
      return;
    }

    // A value or a note may hold `->` (gdb prints it); a line with no `|` that has one is an arrow or a pointer.
    const arrow = /^([^|]+?)\s*->\s*([^|]+)$/.exec(text);

    if (!inSteps) {
      const option = /^(input|size|via|start|when):\s*(.*)$/i.exec(text);
      if (option) {
        options.push({ line, key: option[1].toLowerCase(), value: option[2] });
        return;
      }
      const header = /^(title|caption|id|code|frame):\s*(.*)$/i.exec(text);
      if (header) {
        const [, key, value] = header;
        switch (key.toLowerCase()) {
          case 'title':
            diagram.title = value;
            break;
          case 'caption':
            diagram.captions[0] = value;
            break;
          case 'id':
            if (!/^[a-z][\w-]*$/i.test(value)) throw new BlockError(line, 'id ใช้ได้เฉพาะ a-z, 0-9, - และ _ ขึ้นต้นด้วยตัวอักษร');
            diagram.id = value;
            break;
          case 'code':
            if (value.toLowerCase() !== 'above') throw new BlockError(line, 'code: ใช้ได้แค่ above (code block ที่อยู่ติดด้านบน)');
            diagram.linksCode = true;
            break;
          default: {
            const frame = /^(.+?)\s=\s(.+?)\s\.\.\s(.+)$/.exec(value);
            if (!frame) throw new BlockError(line, 'frame: เขียนเป็น frame: ชื่อ = ช่องแรก .. ช่องสุดท้าย');
            frames.push({ line, title: frame[1].trim(), from: frame[2].trim(), to: frame[3].trim() });
          }
        }
        return;
      }
      const group = /^\[(.+?)\]\s*(bytes)?$/i.exec(text);
      if (group) {
        diagram.groups.push({ title: group[1].trim(), bytes: Boolean(group[2]), cells: [], frames: [] });
        return;
      }
      if (arrow) {
        point(arrow[1], arrow[2], line);
        return;
      }
      const { parts, color, pointers } = columns(text, line);
      if (parts.length < 2 || !parts[0]) throw new BlockError(line, 'ช่อง memory เขียนเป็น ชื่อ | ค่า');
      const [label, value, note = ''] = parts;
      if (state.cells.has(label)) throw new BlockError(line, `ชื่อช่อง "${label}" ซ้ำ`);
      if (diagram.groups.length === 0) diagram.groups.push({ title: '', bytes: false, cells: [], frames: [] });
      const current = diagram.groups.at(-1)!;
      current.cells.push(label);
      groupOf.set(label, current);
      const created: CellState = { tokens: [], note: '', color: '', hidden: false };
      change(created, value, note, color);
      state.cells.set(label, created);
      for (const name of pointers) state.pointers.set(name, label);
      return;
    }

    if (/^input:/i.test(text)) throw new BlockError(line, MIXED);

    const set = /^(.+?)\s=(?:\s(.*))?$/.exec(text);
    if (set) {
      const { parts, color } = columns(set[2] ?? '', line);
      for (const label of span(set[1], line)) change(cell(label, line), parts[0], parts[1], color);
      return;
    }

    if (arrow) {
      point(arrow[1], arrow[2], line);
      return;
    }

    const { parts, color } = columns(text, line);
    if (color === undefined && parts.length < 2) {
      throw new BlockError(line, 'ไม่เข้าใจบรรทัดนี้ ใช้ ชื่อ = ค่า, ตัวชี้ -> ชื่อ, ชื่อ #สี หรือ line: เลขบรรทัด');
    }
    for (const label of span(parts[0], line)) change(cell(label, line), undefined, parts[1], color);
  });

  if (first.cells.size === 0) throw new BlockError(1, 'ยังไม่มีช่อง memory เขียนเป็น ชื่อ | ค่า');
  for (const frame of frames) {
    const group = groupOf.get(frame.from);
    if (!group || group !== groupOf.get(frame.to) || group.bytes) {
      throw new BlockError(frame.line, 'frame: ช่องแรกและช่องสุดท้ายต้องอยู่ในกลุ่มเดียวกัน (กลุ่มแบบแถว)');
    }
    group.frames.push(frame);
  }
  if (options.length) diagram.input = inputOf(options, first.cells, span);
  return diagram;
}

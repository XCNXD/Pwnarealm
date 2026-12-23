/**
 * Text pasted from a terminal, turned into the block that shows it best. The editor runs this on
 * the selection:
 *
 *   gdb `x/8gx`, `x/20wx`, `x/16bx` …      -> ```memory, one 8-byte row per line
 *   pwndbg `stack` / `telescope`, gef       -> ```memory, registers become pointers
 *   checksec output                         -> ```checksec
 *   vmmap, /proc/pid/maps                   -> ```vmmap
 *   a `tree` listing                        -> ```tree
 *   anything with shell or debugger prompts -> ```gdb
 *
 * One command with its output (`pwndbg> x/20x $rsp` and the dump under it) counts as the output;
 * several commands are a session.
 */

export type DumpKind = 'memory' | 'checksec' | 'vmmap' | 'gdb' | 'tree';
export interface Converted {
  kind: DumpKind;
  /** The whole fenced block, without a newline at the end. */
  markdown: string;
}

const MAX_ROWS = 64;
const ROW_BYTES = 8;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const SYMBOL = '[\\w.@+$:-]+';

/** Fence languages that render the same block; a selection already fenced as its own kind has nothing to convert. */
const LANGUAGES: Record<DumpKind, string[]> = {
  memory: ['memory'],
  checksec: ['checksec'],
  vmmap: ['vmmap'],
  gdb: ['gdb', 'console'],
  tree: ['tree'],
};

/**
 * Prompts that are safe to spot in arbitrary text, with the command behind them. `# ` is left
 * out: in a Markdown file it is a heading far more often than a root shell.
 */
const PROMPT = new RegExp(
  '^(?:' +
    '(?:\\(remote\\) )?(?:pwndbg>|gef➤|gef>|gdb-peda\\$|\\(gdb\\)|\\(lldb\\)|\\[0x[0-9a-f]+\\]>)' +
    '|\\$|>>>|└─[$#]' +
    '|(?:\\([\\w.-]+\\) ?)?[\\w.-]+@[\\w.-]+:\\S*[$#]' +
    ')(?: +(.*))?$',
);
/** The first line of Kali's two-line prompt; the command is on the `└─$` line under it. */
const PROMPT_HEAD = /^┌──\(/;
/** `───[ STACK ]───` in pwndbg, `─── stack ───` in gef. */
const RULE = /^─{3,}/;

/** `0x7ffe1000 <buf+16>:  0x41414141  0x41414141` */
const X_LINE = new RegExp(`^(0x[0-9a-f]+)(?:\\s+<(${SYMBOL})>)?:((?:\\s+0x[0-9a-f]{1,16})+)$`, 'i');
/** `05:0028│+008 0x7ffe1028 —▸ 0x401136 (win) ◂— push rbp`: index, offset, registers, address, then what is stored there. */
const SLOT = /^([0-9a-f]{2,}):([0-9a-f]{4,})[│|]\s*((?:\S+\s+)*?)(0x[0-9a-f]+)(?:\s+\([^)]*\))?\s+(—▸|◂—)\s+(\S.*)$/i;
/** `... ↓  3 skipped`: the slot above repeats. Old pwndbg leaves the count out. */
const SKIPPED = /^(?:\.\.\.|…)\s*↓(?:\s+(\d+)\s+skipped)?$/;
/**
 * `0x00007ffe1028│+0x0028: 0x0000000000401136  →  <win+0> push rbp  ← $rsp`
 * A slot that holds text is printed as that text, cut with `[...]` when long: `+0x0000: "AAAAAAAA[...]"`.
 */
const GEF_SLOT = /^(0x[0-9a-f]+)[│|]\+0x[0-9a-f]+:\s+(?:0x([0-9a-f]+)|"((?:[^"\\]|\\.)*)")(.*)$/i;
const GEF_TARGET = new RegExp(`→\\s+<(${SYMBOL}?)(?:\\+0)?>`);
/** `0x401136 (win)`: what a slot points at. */
const POINTER = new RegExp(`^(0x[0-9a-f]+)(?:\\s+\\((${SYMBOL})\\))?`, 'i');
/** `rsp`, and `rsi-6` for a register that points into the middle of a slot. */
const REGISTER = /^([a-z][a-z0-9]{1,4})(?:[+-](?:0x)?[0-9a-f]+)?$/i;

/** Two addresses and a permission column: pwndbg, gef, `info proc mappings` and /proc/pid/maps all have them. */
const REGION = /^(?:►\s*)?(?:0x)?[0-9a-f]{4,16}(?:-|\s+)(?:0x)?[0-9a-f]{4,16}\s+(?:.*\s)?[r-][w-][x-][ps]?(?:\s|$)/i;
const REGION_HEADER = /^(?:LEGEND:|\[ ?Legend:|Start\b|process \d+|Mapped address spaces:)/i;

const CHECKSEC_LINE = /^(?:RELRO|Stack|Canary|NX|PIE|Fortify|SHSTK|IBT|RWX|Stripped)\s*:/i;
const CHECKSEC_TABLE = /RELRO\s+STACK CANARY\s+NX\s+PIE/i;

const BRANCH = /^[│|\s]*(?:├──|└──|\|--|`--|\+--)\s/;
const TREE_SUMMARY = /^\d+ director(?:y|ies)(?:, \d+ files?)?$/;

const blank = (line: string) => line.trim() === '';

/** What was typed after a prompt: undefined for a line without one, empty for a prompt alone. */
const commandOf = (line: string) => {
  const prompt = PROMPT.exec(line);
  return prompt ? (prompt[1] ?? '').trim() : undefined;
};

function trimBlank(lines: string[]) {
  let from = 0;
  let to = lines.length;
  while (from < to && blank(lines[from])) from++;
  while (to > from && blank(lines[to - 1])) to--;
  return lines.slice(from, to);
}

/** The body of a selection that was taken together with its fence, and the language the fence names. */
function unwrap(lines: string[]) {
  const open = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(lines[0] ?? '');
  const close = lines.at(-1)?.trim() ?? '';
  if (!open || lines.length < 2 || !close.startsWith(open[1]) || close.replaceAll(open[1][0], '') !== '') {
    return { lines, language: '' };
  }
  return { lines: trimBlank(lines.slice(1, -1)), language: open[2].toLowerCase() };
}

/** A fenced block. The fence grows when the body has fence lines of its own. */
function fenced(language: string, body: string[]) {
  const longest = body.reduce((n, line) => Math.max(n, /^\s*(`+)/.exec(line)?.[1].length ?? 0), 2);
  const fence = '`'.repeat(longest + 1);
  return [fence + language, ...body, fence].join('\n');
}

/* ----------------------------------------------------------------------------
 * memory
 * ------------------------------------------------------------------------- */

const ESCAPES: Record<string, number | undefined> = { n: 10, t: 9, r: 13, '0': 0 };
const utf8 = new TextEncoder();

/** The bytes of a string as a debugger prints it: `AAAA\n\x00`. */
function stringBytes(text: string) {
  const bytes: number[] = [];
  for (const [, hex, escaped, plain] of text.matchAll(/\\x([0-9a-f]{2})|\\(.)|([^\\])/gi)) {
    if (hex) bytes.push(parseInt(hex, 16));
    else if (escaped) bytes.push(ESCAPES[escaped] ?? escaped.charCodeAt(0));
    else bytes.push(...utf8.encode(plain));
  }
  return bytes;
}

/** `size` bytes of a number, lowest first: the order they have in memory. */
function littleEndian(value: bigint, size: number) {
  return Array.from({ length: size }, (_, i) => Number((value >> BigInt(8 * i)) & 0xffn));
}

/**
 * What a pwndbg slot holds, from the text after its address: a pointer (`—▸ 0x401136 (win)`),
 * a number (`◂— 0x4141414141414141 ('AAAAAAAA')`, `◂— 0`) or the start of a long string.
 * An address inside code is followed by an instruction, which says nothing about the bytes.
 */
function slotValue(arrow: string, rest: string, size: number): { bytes: number[]; target?: string } | undefined {
  if (arrow === '—▸') {
    const pointer = POINTER.exec(rest);
    return pointer ? { bytes: littleEndian(BigInt(pointer[1]), size), target: pointer[2] } : undefined;
  }
  const number = /^(0x[0-9a-f]+|\d+)(?:\s|$)/i.exec(rest);
  if (number) return { bytes: littleEndian(BigInt(number[1]), size) };
  const string = /^'((?:[^'\\]|\\.)*)'/.exec(rest) ?? /^"((?:[^"\\]|\\.)*)"/.exec(rest);
  if (!string) return undefined;
  // A string shorter than the slot ends in its NUL.
  const bytes = stringBytes(string[1]).slice(0, size);
  return { bytes: [...bytes, ...new Array<number>(size - bytes.length).fill(0)] };
}

/** Bytes per pwndbg slot: `03:0018│` is the fourth slot at offset 0x18, so 8. */
function slotSize(lines: string[]) {
  for (const line of lines) {
    const slot = SLOT.exec(line);
    const index = slot ? parseInt(slot[1], 16) : 0;
    if (index > 0) return parseInt(slot![2], 16) / index;
  }
  return 8;
}

/**
 * Every line has to be part of a dump, otherwise this is not one. The bytes go into one map
 * by address, so words of any size, a count that does not fill the last row, and the same
 * address pasted twice all end up as distinct rows of at most 8 bytes.
 *
 * `command` is the debugger command that printed the dump, when it was selected too.
 */
function memoryBlock(source: string[], command: string | undefined): string | undefined {
  const lines = source.map((line) => line.trim()).filter((line) => line && !RULE.test(line));
  if (lines.length === 0) return undefined;

  const memory = new Map<bigint, number>();
  const marks = new Map<bigint, { pointers: string[]; note: string }>();
  const size = slotSize(lines);
  let stack = false;
  /** The value written last and the address after it, for `... ↓` lines. */
  const last = { end: 0n, bytes: [] as number[] };
  let gapOpen = false;

  const write = (address: bigint, bytes: number[]) => {
    bytes.forEach((byte, i) => memory.set(address + BigInt(i), byte));
    last.end = address + BigInt(bytes.length);
    last.bytes = bytes;
  };
  const repeat = (times: number) => {
    for (let i = 0; i < times; i++) write(last.end, last.bytes);
  };

  for (const line of lines) {
    const dump = X_LINE.exec(line);
    if (dump) {
      const words = dump[3].trim().split(/\s+/);
      // gdb pads every word to its size, so the digits tell b, h, w and g apart.
      const digits = Math.max(...words.map((word) => word.length - 2));
      const width = digits <= 2 ? 1 : digits <= 4 ? 2 : digits <= 8 ? 4 : 8;
      const address = BigInt(dump[1]);
      marks.set(address, { pointers: [], note: dump[2] ? `<${dump[2]}>` : '' });
      words.forEach((word, i) => write(address + BigInt(i * width), littleEndian(BigInt(word), width)));
      continue;
    }

    const skipped = SKIPPED.exec(line);
    if (skipped) {
      if (last.bytes.length === 0) return undefined;
      if (skipped[1]) repeat(Number(skipped[1]));
      else gapOpen = true;
      continue;
    }

    const slot = SLOT.exec(line);
    const gef = slot ? null : GEF_SLOT.exec(line);
    if (!slot && !gef) return undefined;
    stack = true;
    const address = BigInt(slot ? slot[4] : gef![1]);
    if (gapOpen) {
      // Without a count, the next address tells how many slots were left out.
      repeat(Number((address - last.end) / BigInt(last.bytes.length)));
      gapOpen = false;
    }
    if (slot) {
      const value = slotValue(slot[5], slot[6], size);
      if (!value) return undefined;
      const pointers = slot[3].split(/\s+/).flatMap((token) => REGISTER.exec(token)?.[1].toLowerCase() ?? []);
      marks.set(address, { pointers, note: value.target ? `→ ${value.target}` : '' });
      write(address, value.bytes);
    } else {
      const [, shown, digits, string, rest] = gef!;
      const registers = /←\s*(\$\w+(?:,\s*\$\w+)*)\s*$/.exec(rest)?.[1].split(/,\s*/) ?? [];
      const target = GEF_TARGET.exec(rest)?.[1];
      marks.set(address, { pointers: registers.map((name) => name.slice(1)), note: target ? `→ ${target}` : '' });
      // gef pads addresses and values alike to the pointer size, so either tells 32-bit from 64-bit.
      const width = (digits ?? shown.slice(2)).length > 8 ? 8 : 4;
      if (digits !== undefined) {
        write(address, littleEndian(BigInt(`0x${digits}`), width));
      } else {
        // The slot is the first bytes of the text; one shorter than the slot ends in its NUL.
        const bytes = stringBytes(string.replace(/\[\.\.\.\]$/, '')).slice(0, width);
        write(address, [...bytes, ...new Array<number>(width - bytes.length).fill(0)]);
      }
    }
  }

  const addresses = [...memory.keys()].sort((a, b) => (a < b ? -1 : 1));
  const rows: { address: bigint; bytes: number[] }[] = [];
  for (const address of addresses) {
    const row = rows.at(-1);
    if (row && row.bytes.length < ROW_BYTES && address === row.address + BigInt(row.bytes.length)) row.bytes.push(memory.get(address)!);
    else rows.push({ address, bytes: [memory.get(address)!] });
  }

  const base = rows[0].address;
  // `x/4gx $rsp`: the dump starts where that register points.
  const register = /^x(?:\/\w+)?\s+\$([a-z][a-z0-9]{1,4})$/i.exec(command ?? '')?.[1].toLowerCase();
  if (register) marks.get(base)!.pointers.push(register);
  const shown = rows.slice(0, MAX_ROWS);
  const width = Math.max(2, (shown.at(-1)!.address - base).toString(16).length);
  const body = shown.map((row) => {
    const here = row.bytes.flatMap((_, i) => marks.get(row.address + BigInt(i)) ?? []);
    const note = [`0x${row.address.toString(16)}`, ...here.map((mark) => mark.note).filter(Boolean)].join(' ');
    const pointers = [...new Set(here.flatMap((mark) => mark.pointers))];
    const label = `+0x${(row.address - base).toString(16).padStart(width, '0')}`;
    const bytes = row.bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
    return `${label} | ${bytes} | ${note}${pointers.length ? ` <- ${pointers.join(', ')}` : ''}`;
  });

  const header = [`title: ${command || `${stack ? 'Stack' : 'Memory'} ที่ 0x${base.toString(16)}`}`];
  if (rows.length > MAX_ROWS) header.push(`caption: แสดง ${MAX_ROWS} แถวแรก จากทั้งหมด ${rows.length} แถว`);
  return fenced('memory', [...header, ...body]);
}

/* ----------------------------------------------------------------------------
 * checksec, vmmap, tree, session
 * ------------------------------------------------------------------------- */

/** The lines without the indentation they all share. */
function dedent(lines: string[]) {
  const filled = lines.filter((line) => !blank(line));
  const indent = filled.reduce((n, line) => Math.min(n, line.length - line.trimStart().length), Infinity);
  return filled.map((line) => line.slice(indent));
}

/** The block parses pasted output itself and skips lines it does not know, so the text stays as it is. */
function checksecBlock(lines: string[]) {
  const known = lines.filter((line) => CHECKSEC_LINE.test(line.trim())).length;
  if (known < 2 && !lines.some((line) => CHECKSEC_TABLE.test(line))) return undefined;
  return fenced('checksec', dedent(lines));
}

function vmmapBlock(lines: string[]) {
  const rows = lines.map((line) => line.trim()).filter(Boolean);
  const regions = rows.filter((row) => REGION.test(row));
  if (regions.length === 0 || !rows.every((row) => REGION.test(row) || REGION_HEADER.test(row))) return undefined;
  // pwndbg right-aligns its columns; the block only needs them separated.
  return fenced('vmmap', regions.map((row) => row.replace(/[ \t]+/g, ' ')));
}

/** The first line may be the root folder; everything under it has to hang on a branch. */
function treeBlock(lines: string[]) {
  const rows = lines.filter((line) => !blank(line) && !TREE_SUMMARY.test(line.trim()));
  if (!rows.some((row) => BRANCH.test(row)) || !rows.slice(1).every((row) => BRANCH.test(row))) return undefined;
  return fenced('tree', dedent(rows));
}

function output(lines: string[], command?: string): Converted | undefined {
  const memory = memoryBlock(lines, command);
  if (memory) return { kind: 'memory', markdown: memory };
  const vmmap = vmmapBlock(lines);
  if (vmmap) return { kind: 'vmmap', markdown: vmmap };
  const checksec = checksecBlock(lines);
  if (checksec) return { kind: 'checksec', markdown: checksec };
  const tree = treeBlock(lines);
  if (tree) return { kind: 'tree', markdown: tree };
  return undefined;
}

function detect(lines: string[]): Converted | undefined {
  // A session copied up to the next prompt ends in an empty one.
  while (lines.length && commandOf(lines.at(-1)!) === '') lines = trimBlank(lines.slice(0, -1));
  const session = (): Converted => ({ kind: 'gdb', markdown: fenced('gdb', lines) });

  const prompts = lines.filter((line) => commandOf(line) !== undefined).length;
  if (prompts > 1) return session();
  if (prompts === 0) return output(lines) ?? (lines.some((line) => RULE.test(line) && /[a-z]/i.test(line)) ? session() : undefined);
  const at = PROMPT_HEAD.test(lines[0]) ? 1 : 0;
  const command = commandOf(lines[at]);
  return (command && output(trimBlank(lines.slice(at + 1)), command)) || session();
}

/** The block for `text`, or undefined when it is not something a block can show. */
export function convertDump(text: string): Converted | undefined {
  const plain = text.replace(ANSI, '').split(/\r?\n/).map((line) => line.trimEnd());
  const { lines, language } = unwrap(trimBlank(plain));
  if (lines.length === 0) return undefined;
  const found = detect(lines);
  return found && !LANGUAGES[found.kind].includes(language) ? found : undefined;
}

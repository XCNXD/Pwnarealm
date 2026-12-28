import { BlockError, card, copyButton, h, inline, scrollable } from './shared.ts';
import type { Hast, Meta } from './shared.ts';
import { guessKind, stripAnsi } from './vmmap.ts';

/**
 * ```gdb and ```console: a terminal session pasted as it was, drawn as commands and their output.
 *
 *   ```gdb title="หา offset" {4} "0x401136" fold=12 open="STACK,BACKTRACE"
 *   $ gdb ./chall
 *   // ข้อความอธิบายแทรก ใช้ `code` ได้
 *   pwndbg> x/4gx $rsp
 *   0x7fffffffdd60: 0x4141414141414141 0x4141414141414141
 *   ```
 *
 * A line that starts with a prompt is a command (one that ends in `\` goes on in the next line),
 * `// ` is a note from the author, everything else is output. Output that looks like either, such
 * as the `# comment` lines of a script shown with `cat`, takes a `\` in front: `\# comment`.
 * `{4}` marks lines of the fence, `"text"` marks that text wherever it appears. pwndbg and gef
 * context rules (`───[ STACK ]───`) become foldable sections; other output longer than `fold`
 * lines keeps its first eight (or `fold`, when that is less) and folds the rest.
 */

// Only debuggers get a `word>` prompt: `mysql>` or a quoted `>` in program output must stay output.
const DEBUGGER = String.raw`(?:\(remote\) )?(?:pwndbg>|gef(?:➤|>)|gdb-peda\$)|\((?:gdb|lldb|rr|Pdb)\)|\[0x[0-9a-fA-F]+\]>`;
/** Shell prompts that say whose they are: bash `kali@kali:~$`, `[kali@kali ~]$`, zsh `kali@kali ~ %`, and Kali's second line. */
const NAMED = String.raw`[\w.-]+@[\w.-]+:\S*[$#]|\[[\w.-]+@[\w.-]+ [^\]]*\][$#]|[\w.-]+@[\w.-]+ \S+ [%#]|└─+[$#]`;
/**
 * A prompt at the start of a line. It must be followed by a space or the end of the line, which is
 * what keeps gdb's `$1 = 5` and `#0  main ()` as output. A shell prompt may have the names of
 * virtualenv and conda environments in front: `(venv) kali@kali:~$`, `(base) $`.
 */
const PROMPT = new RegExp(
  String.raw`^(?:(?<debugger>${DEBUGGER})|(?<python>>>>)|(?:\([\w.-]+\) )*(?:(?<named>${NAMED})|(?<bare>[$#%])))(?: +|$)`,
);
const NOTE = /^\/\/(?: |$)/;
/** `\# text` and `\// text`: the backslash is there to keep a line from being read as a prompt or a note. */
const escaped = (text: string): boolean => text.startsWith('\\') && (PROMPT.test(text.slice(1)) || NOTE.test(text.slice(1)) || escaped(text.slice(1)));
/** Kali draws its prompt on two lines: `┌──(kali㉿kali)-[~]` and then `└─$ command`. */
const PROMPT_HEAD = /^┌─+[([]/;
const PROMPT_TAIL = /^└─+[$#](?: |$)/;

/** `───[ STACK ]───` (pwndbg), `─── stack ────` (gef) and the bare rule that closes a context. */
const RULE = /^\s*[─━═]{3,}\s*(?:\[\s*(.*?)\s*\]|(.*?))\s*[─━═]*\s*$/;
const LEGEND = /^\s*(?:LEGEND:|\[ ?Legend:)/;
/** Sections a reader looks at first; `open="…"` in the meta replaces the list. */
const OPEN = ['DISASM', 'CODE', 'STACK', 'SOURCE'];
const FOLD = 16;
const HEAD = 8;

const REGISTER = String.raw`(?:r[a-d]x|r[sd]i|r[sbi]p|r(?:[89]|1[0-5])[dwb]?|e[a-d]x|e[sd]i|e[sbi]p|[re]?flags|[c-gs]s|[fg]s_base)`;
/**
 * What gets its own colour in a line of output:
 *   here      the marker of the current instruction or frame: `►` (pwndbg), `=>` (gdb), `→` (gef)
 *   register  names at the start of a line: ` RAX  0`, `$rax   : 0`, `rax  0x1c  28`, and behind the
 *             offset column of a telescope (`00:0000│ rsp 0x7ffe…`)
 *   address   0x… numbers, in the hues every block gives to regions (stack ochre, heap teal, code
 *             terracotta, libraries lavender) when `guessKind` in vmmap.ts recognises the value; its
 *             comment lists the ranges and where the guess goes wrong
 *   symbol    `<main+40>`, and pwndbg's `(main+40)` right after an address
 *   string    '…' and "…"; an apostrophe inside a word does not open one
 * A lookbehind stands after the text it qualifies, so it only runs where that text was found.
 */
const TOKEN = new RegExp(
  [
    String.raw`(?<here>^\s*(?:►|=>|→)(?=\s))`,
    String.raw`(?<register>${REGISTER}(?<=^\s*(?:[0-9a-f]{2}:[0-9a-f]{4}│)?[ *]*\$?(?:${REGISTER} )*${REGISTER})(?=(?: ${REGISTER})*(?:\s*:|\s+[-0-9—◂[])))`,
    String.raw`(?<address>\b0x[0-9a-f]+)`,
    String.raw`(?<symbol><[\w.@$:+*~-]+>|\((?<=0x[0-9a-f]+ \()[a-z_.][\w.@$+-]*\))`,
    String.raw`(?<string>(?<![\w'"])(?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")(?!\w))`,
  ].join('|'),
  'gi',
);

const VALUE = String.raw`-?(?:0x[0-9a-f]+|\d+)`;
const WORD = '(?:0x)?[0-9a-f]{16}';
/**
 * The address a line of a memory dump starts with, up to its first value: what `x/4gx` and `x/8xb`
 * print (`0x7fffffffdd60 <buf+8>:` and then nothing but numbers), and the rows of pwndbg's `dq` and
 * `vis_heap_chunks`, which have no colon but two whole words. A row of `info proc mappings` is neither.
 */
const DUMP = new RegExp(String.raw`^\s*(?:0x[0-9a-f]+(?: <[^<>]+>)?:\s+(?=${VALUE}(?:\s+${VALUE})+\s*$)|(?:0x)?[0-9a-f]+\s+(?=${WORD}\s+${WORD}(?:\s|$)))`, 'i');
/** Text laid out in columns, or drawn: a table, disassembly, a telescope. It means nothing once it wraps. */
const LAID_OUT = /\S(?:\t|\s{2,})\S|[\u2500-\u259f]/;
/** At least one word. A banner drawn from `|`, `_` and `/` has none. */
const WORDS = /[\p{L}\p{N}]{3}/u;

interface Piece {
  text: string;
  kind?: string;
  /** For an address: what it points into. */
  into?: string;
}
type Range = [from: number, to: number];
interface Line {
  /** 1-based line of the fence. */
  line: number;
  text: string;
}
interface Row extends Line {
  prompt: string;
  /** False for the first line of a two-line prompt, which has no command on it. */
  typed: boolean;
}
interface Block {
  /** Set for a pwndbg/gef section, with the filler stripped. */
  title?: string;
  lines: Line[];
}
type Entry =
  | { kind: 'note'; text: string }
  /** `tool` is the debugger whose prompt started the command; `python` allows `...` rows. */
  | { kind: 'command'; rows: Row[]; tool?: string; python: boolean }
  | { kind: 'output'; blocks: Block[] };

/** What the fence's meta asks for, resolved once. */
interface Look {
  lines: Set<number>;
  marks: string[];
  fold: number;
  open: Set<string>;
}

function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const [kind, value] = Object.entries(match.groups!).find(([, hit]) => hit !== undefined)!;
    const into = kind === 'address' ? guessKind(BigInt(value)) : undefined;
    // A number that is no known kind of address stays part of the plain text around it.
    if (kind === 'address' && !into) continue;
    out.push({ text: text.slice(last, match.index) }, { text: value, kind, into });
    last = match.index + value.length;
  }
  out.push({ text: text.slice(last) });
  return out;
}

/** Where the "text" marks occur in a line, merged so that overlapping marks make one highlight. */
function marked(text: string, marks: string[]): Range[] {
  const found: Range[] = [];
  for (const mark of marks) {
    for (let at = text.indexOf(mark); at !== -1; at = text.indexOf(mark, at + mark.length)) found.push([at, at + mark.length]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const range of found) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged;
}

const span = (piece: Piece, text: string): Hast =>
  piece.kind
    ? h('span', { className: [`ss-${piece.kind}`], ...(piece.into && { dataInto: piece.into }) }, text)
    : { type: 'text', value: text };

/** Coloured pieces as nodes. A mark may start and end in the middle of a piece, or run over several. */
function paint(parts: Piece[], ranges: Range[]): Hast[] {
  const out: Hast[] = [];
  let mark: Hast | undefined;
  let offset = 0;
  for (const piece of parts) {
    const end = offset + piece.text.length;
    for (let at = offset; at < end; ) {
      const range = ranges.find(([, to]) => to > at);
      const inside = range !== undefined && range[0] <= at;
      const stop = Math.min(end, inside ? range[1] : (range?.[0] ?? end));
      const node = span(piece, piece.text.slice(at - offset, stop - offset));
      if (!inside) {
        mark = undefined;
        out.push(node);
      } else {
        if (!mark) out.push((mark = h('mark', { className: ['ss-mark'] })));
        mark.children!.push(node);
      }
      at = stop;
    }
    offset = end;
  }
  return out;
}

/** A line the author points at, which folding must never hide. */
const pointedAt = (line: Line, look: Look) => look.lines.has(line.line) || marked(line.text, look.marks).length > 0;

/** How many columns a text takes in a terminal, where a tab goes on to the next multiple of eight. */
function columns(text: string): number {
  let at = 0;
  for (const char of text) at += char === '\t' ? 8 - (at % 8) : 1;
  return at;
}

/**
 * How a line too long for its card goes on in the next row: `at` is the column it goes on from, `width`
 * the widest thing that must still fit there. A dump breaks between its values and hangs them under
 * the first; a sentence goes on two columns in. Undefined for a line that must stay in one piece.
 */
function wrapping(text: string): { at: number; width: number } | undefined {
  const address = DUMP.exec(text)?.[0];
  if (address) return { at: columns(address), width: Math.max(...text.slice(address.length).split(/\s+/).map((value) => value.length)) };
  if (LAID_OUT.test(text) || !WORDS.test(text)) return undefined;
  return { at: columns(/^\s*/.exec(text)![0]) + 2, width: 0 };
}

/**
 * The line with the highlight that ends nearest to the start of a box. When even that one is past the
 * edge of the card, the box opens scrolled to it. One in a line that wraps is always in view.
 */
function nearestMark(lines: Line[], look: Look): Line | undefined {
  let nearest: Line | undefined;
  let least = Infinity;
  for (const line of lines) {
    const [first] = marked(line.text, look.marks);
    if (!first) continue;
    const end = wrapping(line.text) ? 0 : columns(line.text.slice(0, first[1]));
    if (end >= least) continue;
    least = end;
    nearest = line;
  }
  return nearest;
}

/** `seek` is set for the line `nearestMark` answers with. */
function outputLine(line: Line, look: Look, seek: boolean): Hast {
  const parts = pieces(line.text);
  const now = parts.some((piece) => piece.kind === 'here');
  const wrap = wrapping(line.text);
  const text = paint(parts, marked(line.text, look.marks));
  if (seek && !wrap) (text.find((node) => node.tagName === 'mark')!.properties!.className as string[]).push('ss-seek');
  return h(
    'div',
    {
      className: ['ss-line', wrap && 'ss-wrap', now && 'ss-now', look.lines.has(line.line) && 'ss-hl'].filter(Boolean),
      ...(wrap && { style: `--at:${wrap.at};--width:${wrap.width}` }),
    },
    text,
  );
}

/** The box output stands in. It scrolls sideways, and takes focus for that, only when a line in it cannot wrap. */
const out = (lines: Line[]) => ({
  className: ['ss-out', 'blk-scroll'],
  ...(lines.some((line) => line.text.trim() !== '' && !wrapping(line.text)) && scrollable('ผลลัพธ์')),
});

/** Output outside a section: long listings keep their first lines and fold the rest. */
function listing(lines: Line[], look: Look): Hast {
  const head = look.fold > 0 && lines.length > look.fold ? Math.min(HEAD, look.fold) : lines.length;
  const rest = lines.slice(head);
  const nearest = nearestMark(lines, look);
  return h(
    'div',
    out(lines),
    lines.slice(0, head).map((line) => outputLine(line, look, line === nearest)),
    rest.length > 0 &&
      h(
        'details',
        { className: ['ss-more', 'blk-fold'], open: rest.some((line) => pointedAt(line, look)) },
        h('summary', {}, `อีก ${rest.length} บรรทัด`),
        rest.map((line) => outputLine(line, look, line === nearest)),
      ),
  );
}

/** `REGISTERS / show-flags off` and `code:x86:64` are both known by their first word. */
const sectionName = (title: string) => /^[a-z_]*/i.exec(title)![0];

function section(title: string, lines: Line[], look: Look): Hast {
  const name = sectionName(title);
  const nearest = nearestMark(lines, look);
  return h(
    'details',
    { className: ['ss-sec', 'blk-fold'], open: look.open.has(name.toUpperCase()) || lines.some((line) => pointedAt(line, look)) },
    h('summary', {}, h('span', { className: ['ss-sec-name'] }, name), h('span', { className: ['ss-sec-rest'] }, title.slice(name.length))),
    lines.length > 0 && h('div', out(lines), lines.map((line) => outputLine(line, look, line === nearest))),
  );
}

/** What pasting the command back into a terminal needs: its rows without the prompts. */
const typedText = (rows: Row[]) => rows.flatMap((row) => (row.typed ? [row.text] : [])).join('\n');

/** An option such as `-no-pie`. A browser would end a row right after its first hyphen. */
const FLAG = /(?<=\s)(-\S+)/;

/** The shared copy button, dressed for its place: quiet beside a command, the one action of the card in the title bar. */
function copies(text: string, label: string, look: 'blk-btn-text' | 'blk-btn-primary'): Hast {
  const button = copyButton(text, label);
  (button.properties!.className as string[]).push(look);
  return button;
}

function command(rows: Row[], look: Look): Hast {
  const copy = typedText(rows);
  return h(
    'div',
    { className: ['ss-cmd'] },
    h(
      'div',
      { className: ['ss-rows'] },
      rows.map((row) =>
        h(
          'div',
          {
            className: ['ss-row', look.lines.has(row.line) && 'ss-hl'].filter(Boolean),
            // A long command goes on under its own start, not under the prompt.
            ...(row.prompt && row.typed && { style: `--at:${row.prompt.length + 1}` }),
          },
          row.prompt && h('span', { className: ['ss-prompt'] }, `${row.prompt} `),
          // Split on a captured pattern, every second part is an option.
          paint(row.text.split(FLAG).map((text, i) => ({ text, kind: i % 2 ? 'flag' : undefined })), marked(row.text, look.marks)),
        ),
      ),
    ),
    copy.trim() && copies(copy, 'คัดลอก', 'blk-btn-text'),
  );
}

/** Blank lines around a listing are spacing in the terminal; the card has its own. */
function trimmed(lines: Line[]): Line[] {
  const written = (line: Line) => line.text.trim() !== '';
  // With nothing written both searches answer -1, and slice(-1, 0) is empty.
  return lines.slice(lines.findIndex(written), lines.findLastIndex(written) + 1);
}

/** Cut output at pwndbg/gef rules. The legend and rules without a title are decoration and go. */
function blocksOf(lines: Line[]): Block[] {
  const out: Block[] = [{ lines: [] }];
  for (const line of lines) {
    if (LEGEND.test(line.text)) continue;
    const rule = RULE.exec(line.text);
    if (!rule) out.at(-1)!.lines.push(line);
    else out.push({ title: (rule[1] ?? rule[2]) || undefined, lines: [] });
  }
  return out.map((block) => ({ ...block, lines: trimmed(block.lines) })).filter((block) => block.title !== undefined || block.lines.length > 0);
}

function parse(lines: string[]): Entry[] {
  const entries: Entry[] = [];
  let output: Line[] = [];
  // Once a prompt has said whose shell this is, a lone `%` at the start of a line is output, not
  // zsh asking. `$` and `#` stay prompts whatever came before: an exploit started from a named
  // prompt ends in the shell it won, which is pwntools' `$` or root's `#`. A `#` line that is
  // output, such as a comment in a script, takes the `\` escape.
  let named = false;
  const flush = () => {
    const blocks = blocksOf(output);
    if (blocks.length) entries.push({ kind: 'output', blocks });
    output = [];
  };
  lines.forEach((text, index) => {
    const line = index + 1;
    // A command stays open for more rows only while nothing has been printed after it.
    const last = output.length ? undefined : entries.at(-1);
    const running = last?.kind === 'command' ? last : undefined;
    const previous = running?.rows.at(-1);
    const found = PROMPT.exec(text);
    const prompt = named && found?.groups!.bare === '%' ? null : found;
    named ||= prompt?.groups!.named !== undefined;
    const row = prompt && { line, prompt: prompt[0].trimEnd(), text: text.slice(prompt[0].length), typed: true };
    if (previous?.typed && previous.text.endsWith('\\')) {
      // The shell prints `> ` in front of a continued line; it is a prompt, not part of the command.
      const more = /^> /.exec(text)?.[0] ?? '';
      running!.rows.push({ line, prompt: more.trim(), text: text.slice(more.length), typed: true });
    } else if (running?.python && /^\.\.\.(?: |$)/.test(text)) {
      // `...` is a prompt only inside Python's REPL; pwndbg prints `... ↓  3 skipped` as output.
      running.rows.push({ line, prompt: '...', text: text.slice(4), typed: true });
    } else if (escaped(text)) {
      output.push({ line, text: text.slice(1) });
    } else if (NOTE.test(text)) {
      flush();
      entries.push({ kind: 'note', text: text.slice(3) });
    } else if (row && previous && !previous.typed) {
      running!.rows.push(row);
    } else if (row) {
      flush();
      entries.push({ kind: 'command', rows: [row], tool: prompt!.groups!.debugger, python: prompt!.groups!.python !== undefined });
    } else if (PROMPT_HEAD.test(text) && PROMPT_TAIL.test(lines[index + 1] ?? '')) {
      flush();
      entries.push({ kind: 'command', rows: [{ line, prompt: text.trimEnd(), text: '', typed: false }], python: false });
    } else {
      output.push({ line, text });
    }
  });
  flush();
  return entries;
}

/** The debugger in use names the card; a session without one is a terminal, or Python's REPL alone. */
function titleOf(entries: Entry[]): string {
  const commands = entries.flatMap((entry) => (entry.kind === 'command' ? [entry] : []));
  const tool = commands.find((entry) => entry.tool)?.tool;
  if (tool) return tool.startsWith('[') ? 'radare2' : tool.replace('(remote) ', '').replace(/[^\w-]/g, '');
  if (!commands.length) return 'ผลลัพธ์';
  return commands.every((entry) => entry.python) ? 'python' : 'Terminal';
}

export function render(source: string, meta: Meta): Hast {
  const entries = parse(stripAnsi(source).split(/\r?\n/));
  if (!entries.length) throw new BlockError(0, 'ยังไม่มีอะไรข้างใน ใส่คำสั่ง เช่น `$ ./chall` แล้วตามด้วย output');

  const fold = meta.options.fold ?? String(FOLD);
  if (!/^\d+$/.test(fold)) throw new BlockError(0, 'fold ต้องเป็นจำนวนบรรทัด เช่น fold=12 หรือ fold=0 ถ้าไม่ต้องการพับ');
  const open = meta.options.open?.split(',').map((name) => name.trim().toUpperCase()).filter(Boolean) ?? OPEN;
  if (meta.options.open !== undefined) {
    const sections = entries.flatMap((entry) => (entry.kind === 'output' ? entry.blocks : [])).flatMap((block) => (block.title ? [sectionName(block.title).toUpperCase()] : []));
    const unknown = open.find((name) => !sections.includes(name));
    if (unknown) throw new BlockError(0, `open: ไม่มีหัวข้อ ${unknown} ใน output${sections.length ? ` ที่มีคือ ${[...new Set(sections)].join(', ')}` : ''}`);
  }
  const look: Look = { lines: meta.lines, marks: meta.marks.filter(Boolean), fold: Number(fold), open: new Set(open) };

  const commands = entries.flatMap((entry) => (entry.kind === 'command' && typedText(entry.rows).trim() ? [typedText(entry.rows)] : []));
  return card(
    // With a single command its own button already copies everything.
    { kind: 'session', title: meta.title ?? titleOf(entries), actions: [commands.length > 1 && copies(commands.join('\n'), 'คัดลอกทุกคำสั่ง', 'blk-btn-primary')] },
    h(
      'div',
      { className: ['ss-body'] },
      entries.flatMap((entry) => {
        if (entry.kind === 'note') return entry.text.trim() ? [h('p', { className: ['ss-note'] }, inline(entry.text.trim()))] : [];
        if (entry.kind === 'command') return [command(entry.rows, look)];
        const blocks = entry.blocks.map((block) => (block.title === undefined ? listing(block.lines, look) : section(block.title, block.lines, look)));
        return [h('div', { className: ['ss-panel', 'blk-panel'] }, blocks)];
      }),
    ),
  );
}

/**
 * What a ```graph block (src/lib/blocks/graph.ts) knows about x86-64 in Intel syntax: how to read a
 * line, where control goes after it, and a small interpreter that walks a listing to find the route
 * a set of starting values takes. It is used to choose that route and for nothing else.
 *
 * The interpreter is honest rather than complete. A register or flag is unknown until a `case`
 * sets it or an instruction computes it; anything it cannot work out (memory, an instruction it
 * does not model) becomes unknown, and a branch on something unknown stops the walk instead of
 * guessing. What it does compute, it computes exactly: results and ZF SF CF OF PF for the width
 * of the operands.
 *
 * The build runs it for the route the page first shows and <pwn-graph> (src/scripts/graph.ts)
 * runs it again when the reader picks a case or flips a watched bit, so this module must stay
 * free of node, of the DOM and of work at load time.
 */

/* ---------------------------------------------------------------------------
 * Reading a line
 * ------------------------------------------------------------------------ */

const PREFIXES = /^(?:(?:rep[a-z]*|lock|bnd|notrack)\s+)+/i;
const SYMBOL = /\s*<([^>]*)>/g;
const DISTANCE = /^(?:short|near|far)\s+/i;
const LEGACY = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
/** The widths of `r8`, `r8d`, `r8w` and `r8b`, by what follows the number. */
const WIDTHS: Record<string, number> = { '': 64, d: 32, w: 16, b: 8 };
const OTHER_REGISTER = /^(?:[re]?ip|[xyz]mm\d+|[cdefgs]s|st\d?)$/i;
const NUMBER = /^[+-]?(?:0x[0-9a-f]+|0b[01]+|\d[0-9a-f]*h|\d+)$/i;
const SIZE = /^(?:byte|word|dword|qword|xmmword|ptr|short|near|far|offset)$/i;
const WORD = /<[^>]*>|[\p{L}\p{M}\p{N}_.$@?]+/gu;
const RETURNS = /^(?:ret[nfq]?|iret[dq]?)$/;
const CRASHES = /^(?:hlt|ud2|int3|\(bad\))$/;
const BRANCHES = /^(?:j[a-z]+|loop[a-z]*)$/;
/** Functions that do not come back; IDA ends a block at a call to one too. */
const NORETURN = /^_*(?:exit|abort|stack_chk_fail|exitprocess)(?:@plt)?$/i;

export interface Decoded {
  /** In small letters, without `rep`, `lock` and the like in front of it. */
  mnemonic: string;
  operands: string[];
  /** What objdump and gdb print in `<…>` after an address: `main+0x17`, `puts@plt`. */
  symbol: string;
}

/** `rep  movsb`, `je 40113d <main+0x17>`, `mov eax, [rbx+rcx*4]` as a mnemonic and its operands. */
export function decode(text: string): Decoded {
  const symbol = [...text.matchAll(SYMBOL)].at(-1)?.[1] ?? '';
  const [, mnemonic = '', rest = ''] = /^(\S+)\s*(.*)$/.exec(text.replace(SYMBOL, '').trim().replace(PREFIXES, '')) ?? [];
  return { mnemonic: mnemonic.toLowerCase(), operands: rest ? rest.split(',').map((operand) => operand.trim()) : [], symbol };
}

/** A part of one of the sixteen registers: its number, its width and where its lowest bit sits. */
interface View {
  reg: number;
  bits: number;
  shift: number;
}

/** `rax`, `eax`, `ax`, `al`, `ah`, `sil`, `r8`, `r8d`, `r8w`, `r8b`. */
export function viewOf(name: string): View | undefined {
  const lower = name.toLowerCase();
  const numbered = /^r(\d+)([dwb]?)$/.exec(lower);
  if (numbered) {
    const reg = Number(numbered[1]);
    return reg >= 8 && reg <= 15 ? { reg, bits: WIDTHS[numbered[2]], shift: 0 } : undefined;
  }
  const byte = /^([abcd])([lh])$/.exec(lower);
  if (byte) return { reg: LEGACY.indexOf(`${byte[1]}x`), bits: 8, shift: byte[2] === 'h' ? 8 : 0 };
  const [, wide = '', base = '', low = ''] = /^([re]?)([a-z]{2})(l?)$/.exec(lower) ?? [];
  const reg = LEGACY.indexOf(base);
  // `spl` to `dil` exist, `axl` does not; and they have no `e` or `r` form.
  if (reg < 0 || (low && (reg < 4 || wide))) return undefined;
  return { reg, bits: low ? 8 : wide === 'r' ? 64 : wide === 'e' ? 32 : 16, shift: 0 };
}

/** `0x10`, `10h`, `16`, `-1`, `0b1010` as a number; undefined for anything else. */
export function numberOf(text: string): bigint | undefined {
  if (!NUMBER.test(text)) return undefined;
  const negative = text.startsWith('-');
  const digits = text.replace(/^[+-]/, '');
  const value = BigInt(/^\d[0-9a-f]*h$/i.test(digits) ? `0x${digits.slice(0, -1)}` : digits);
  return negative ? -value : value;
}

/** An address the way a listing is searched for it: `0x401136`, whether it was written `401136`, `0x0000000000401136` or `401136h`. */
export function addressOf(text: string): string | undefined {
  const digits = /^(?:0x)?([0-9a-f]+?)h?$/i.exec(text)?.[1];
  return digits === undefined ? undefined : `0x${BigInt(`0x${digits}`).toString(16)}`;
}

/** Where control goes after an instruction. `target` is what a jump names; a jump through a register or memory has none. */
export interface Flow {
  kind: 'next' | 'jump' | 'branch' | 'return' | 'crash';
  target?: string;
}

export function flowOf(text: string): Flow {
  const { mnemonic, operands, symbol } = decode(text);
  if (CRASHES.test(mnemonic) || (mnemonic === 'int' && operands[0] === '3')) return { kind: 'crash' };
  if (RETURNS.test(mnemonic)) return { kind: 'return' };
  if (mnemonic === 'call' && (NORETURN.test(operands[0] ?? '') || NORETURN.test(symbol.replace(/[+-]0x[0-9a-f]+$/i, '')))) return { kind: 'return' };
  if (!BRANCHES.test(mnemonic)) return { kind: 'next' };
  const target = (operands[0] ?? '').replace(DISTANCE, '');
  const direct = target && !/[\s[*]/.test(target) && !viewOf(target) && !OTHER_REGISTER.test(target);
  return { kind: mnemonic === 'jmp' ? 'jump' : 'branch', target: direct ? target : undefined };
}

/** A piece of a line and the colour it gets: the class is `gr-` and the kind. */
export interface Token {
  kind?: 'op' | 'jmp' | 'call' | 'ret' | 'reg' | 'num' | 'ref' | 'size' | 'sym' | 'say';
  text: string;
}

/**
 * A line of assembly with its words told apart: the mnemonic by what it does, registers, numbers,
 * the place a jump goes to (`isTarget`), and the `<main+4>` a disassembler adds.
 */
export function tokens(text: string, isTarget: (word: string) => boolean): Token[] {
  // Not an instruction, as the name of a byte that no longer decodes to one: said, not coloured.
  if (!/^(?:[a-z.][\w.]*|\(bad\))(?:\s|$)/i.test(text)) return [{ kind: 'say', text }];
  const { kind: flow } = flowOf(text);
  const jumps = flow === 'jump' || flow === 'branch';
  const out: Token[] = [];
  let last = 0;
  let mnemonic = true;
  for (const match of text.matchAll(WORD)) {
    const [word] = match;
    const lower = word.toLowerCase();
    const kind: Token['kind'] = word.startsWith('<')
      ? 'sym'
      : mnemonic
        ? BRANCHES.test(lower)
          ? 'jmp'
          : lower === 'call'
            ? 'call'
            : RETURNS.test(lower) || CRASHES.test(lower)
              ? 'ret'
              : 'op'
        : jumps && isTarget(word)
          ? 'ref'
          : viewOf(word) || OTHER_REGISTER.test(word)
            ? 'reg'
            : NUMBER.test(word)
              ? 'num'
              : SIZE.test(word)
                ? 'size'
                : undefined;
    if (match.index > last) out.push({ text: text.slice(last, match.index) });
    out.push({ kind, text: word });
    last = match.index + word.length;
    mnemonic &&= PREFIXES.test(`${word} `);
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/* ---------------------------------------------------------------------------
 * The machine
 * ------------------------------------------------------------------------ */

export const FLAGS = ['ZF', 'SF', 'CF', 'OF', 'PF'] as const;
export type Flag = (typeof FLAGS)[number];
/** True, false, or not known. */
type Maybe = boolean | undefined;

const ALL = (1n << 64n) - 1n;
const CALL_CLOBBERS = [0, 1, 2, 6, 7, 8, 9, 10, 11];
/** Registers an instruction writes without naming them. */
const IMPLICIT: [RegExp, number[]][] = [
  [/^(?:i?mul|i?div)$/, [0, 2]],
  [/^(?:cdq|cqo|cwd|rdtsc)$/, [0, 2]],
  [/^(?:cbw|cwde|cdqe|int|lahf)$/, [0]],
  [/^(?:movs|stos|lods|scas|cmps)[bwdq]$/, [0, 1, 6, 7]],
  [/^(?:cpuid)$/, [0, 1, 2, 3]],
  [/^(?:leave|enter)$/, [4, 5]],
];

export interface Machine {
  /** The sixteen registers, and for each the bits whose value is known. */
  value: bigint[];
  known: bigint[];
  flags: Partial<Record<Flag, boolean>>;
}

const maskOf = ({ bits, shift }: View) => ((1n << BigInt(bits)) - 1n) << BigInt(shift);

function read(machine: Machine, view: View): bigint | undefined {
  const mask = maskOf(view);
  return (machine.known[view.reg] & mask) === mask ? (machine.value[view.reg] & mask) >> BigInt(view.shift) : undefined;
}

/** A write to a 32-bit register clears the upper half, as the processor does; 8 and 16 bits leave the rest alone. */
function write(machine: Machine, view: View, value: bigint | undefined) {
  const mask = maskOf(view);
  const keep = view.bits === 32 ? 0n : ~mask & ALL;
  machine.value[view.reg] = (machine.value[view.reg] & keep) | (((value ?? 0n) << BigInt(view.shift)) & mask);
  machine.known[view.reg] = (view.bits === 32 ? ALL & ~mask : machine.known[view.reg] & keep) | (value === undefined ? 0n : mask);
}

function forget(machine: Machine, regs: number[]) {
  for (const reg of regs) machine.known[reg] = 0n;
}

/** A machine that knows only what `set` says: `{ eax: '0', ZF: '1' }`. Names and values are checked by whoever wrote them down. */
export function boot(set: Record<string, string>): Machine {
  const machine: Machine = { value: Array<bigint>(16).fill(0n), known: Array<bigint>(16).fill(0n), flags: {} };
  for (const [name, text] of Object.entries(set)) {
    const view = viewOf(name);
    if (view) write(machine, view, BigInt.asUintN(view.bits, BigInt(text)));
    else machine.flags[name as Flag] = text !== '0';
  }
  return machine;
}

type Operand = { kind: 'reg'; view: View } | { kind: 'imm'; value: bigint } | { kind: 'other' };

function operandOf(text: string): Operand {
  const view = viewOf(text);
  if (view) return { kind: 'reg', view };
  const value = numberOf(text);
  return value === undefined ? { kind: 'other' } : { kind: 'imm', value };
}

/** Even number of set bits in the low byte. */
function parity(value: bigint) {
  let byte = Number(value & 0xffn);
  byte ^= byte >> 4;
  byte ^= byte >> 2;
  byte ^= byte >> 1;
  return (byte & 1) === 0;
}

/**
 * One instruction that is not a jump. What it writes is computed when everything it reads is
 * known, and forgotten otherwise.
 */
export function step(machine: Machine, text: string) {
  const { mnemonic, operands } = decode(text);
  const [first, second] = operands.map(operandOf);
  const bits = first?.kind === 'reg' ? first.view.bits : second?.kind === 'reg' ? second.view.bits : 0;
  const width = BigInt(bits);
  const sign = bits ? 1n << (width - 1n) : 0n;
  const get = (operand: Operand | undefined) =>
    operand?.kind === 'reg' ? read(machine, operand.view) : operand?.kind === 'imm' && bits ? BigInt.asUintN(bits, operand.value) : undefined;
  const put = (value: bigint | undefined) => {
    if (first?.kind === 'reg') write(machine, first.view, value);
  };
  /** ZF, SF and PF of a result, with whatever else the instruction decided. */
  const flag = (result: bigint, rest: Partial<Record<Flag, boolean>>) => {
    Object.assign(machine.flags, { ZF: result === 0n, SF: (result & sign) !== 0n, PF: parity(result) }, rest);
  };
  const adjustStack = (by: bigint) => {
    const rsp = { reg: 4, bits: 64, shift: 0 };
    const top = read(machine, rsp);
    write(machine, rsp, top === undefined ? undefined : BigInt.asUintN(64, top + by));
  };

  switch (mnemonic) {
    case 'nop':
    case 'endbr64':
    case 'endbr32':
      return;
    case 'mov':
    case 'movabs':
    case 'movzx':
      return put(get(second));
    case 'movsx':
    case 'movsxd': {
      const value = get(second);
      const from = second?.kind === 'reg' ? second.view.bits : 0;
      return put(value === undefined || !from ? undefined : BigInt.asUintN(bits, BigInt.asIntN(from, value)));
    }
    case 'lea':
      return put(undefined);
    case 'push':
      return adjustStack(-8n);
    case 'pop':
      put(undefined);
      return adjustStack(8n);
    case 'call':
      machine.flags = {};
      return forget(machine, CALL_CLOBBERS);
    case 'syscall':
      return forget(machine, [0, 1, 11]);
    case 'not': {
      const a = get(first);
      return put(a === undefined ? undefined : BigInt.asUintN(bits, ~a));
    }
    case 'inc':
    case 'dec':
    case 'neg': {
      const a = get(first);
      if (a === undefined) {
        machine.flags = mnemonic === 'neg' ? {} : { CF: machine.flags.CF };
        return put(undefined);
      }
      const result = BigInt.asUintN(bits, mnemonic === 'inc' ? a + 1n : mnemonic === 'dec' ? a - 1n : -a);
      // `inc` and `dec` leave CF as it was.
      if (mnemonic === 'neg') flag(result, { CF: a !== 0n, OF: a === sign });
      else flag(result, { OF: (mnemonic === 'inc' ? result : a) === sign });
      return put(result);
    }
    case 'add':
    case 'sub':
    case 'cmp':
    case 'and':
    case 'or':
    case 'xor':
    case 'test': {
      const keeps = mnemonic === 'cmp' || mnemonic === 'test';
      let a = get(first);
      let b = get(second);
      // `xor eax, eax` is zero whatever eax was, and so is a register minus itself.
      const same = first?.kind === 'reg' && second?.kind === 'reg' && first.view.reg === second.view.reg && maskOf(first.view) === maskOf(second.view);
      if (same && (mnemonic === 'xor' || mnemonic === 'sub' || mnemonic === 'cmp')) a = b = 0n;
      if (a === undefined || b === undefined) {
        machine.flags = {};
        if (!keeps) put(undefined);
        return;
      }
      let result: bigint;
      if (mnemonic === 'add') {
        result = BigInt.asUintN(bits, a + b);
        flag(result, { CF: a + b > result, OF: ((a ^ result) & (b ^ result) & sign) !== 0n });
      } else if (mnemonic === 'sub' || mnemonic === 'cmp') {
        result = BigInt.asUintN(bits, a - b);
        flag(result, { CF: a < b, OF: ((a ^ b) & (a ^ result) & sign) !== 0n });
      } else {
        result = mnemonic === 'or' ? a | b : mnemonic === 'xor' ? a ^ b : a & b;
        flag(result, { CF: false, OF: false });
      }
      if (!keeps) put(result);
      return;
    }
    default: {
      // Not modelled: the registers it names may have been written, and so may the flags.
      machine.flags = {};
      for (const operand of operands.map(operandOf)) if (operand.kind === 'reg') write(machine, operand.view, undefined);
      forget(machine, IMPLICIT.find(([pattern]) => pattern.test(mnemonic))?.[1] ?? []);
    }
  }
}

/* ---------------------------------------------------------------------------
 * Branches
 * ------------------------------------------------------------------------ */

/** The conditions after `j`, in pairs of a test and its opposite; a `|` between spellings of one. */
const CONDITIONS = ['o', 'no', 'b|c|nae', 'ae|nb|nc', 'e|z', 'ne|nz', 'be|na', 'a|nbe', 's', 'ns', 'p|pe', 'np|po', 'l|nge', 'ge|nl', 'le|ng', 'g|nle'];
const TESTED: Flag[][] = [['OF'], ['CF'], ['ZF'], ['CF', 'ZF'], ['SF'], ['PF'], ['SF', 'OF'], ['ZF', 'SF', 'OF']];

const either = (a: Maybe, b: Maybe): Maybe => (a || b ? true : a === false && b === false ? false : undefined);
const differ = (a: Maybe, b: Maybe): Maybe => (a === undefined || b === undefined ? undefined : a !== b);
const shown = (value: bigint) => (value < 10n ? String(value) : `0x${value.toString(16)}`);

/** Whether a conditional jump is taken, and the sentence that says why: `ZF = 1`. `taken` is undefined when what it tests is not known. */
function decide(machine: Machine, mnemonic: string): { taken: Maybe; why: string } {
  const f = machine.flags;
  const counter = /^(?:j(r|e)cxz|loop(n?[ez])?)$/.exec(mnemonic);
  if (counter) {
    const name = counter[1] === 'e' ? 'ecx' : 'rcx';
    const view = viewOf(name)!;
    let count = read(machine, view);
    if (count === undefined) return { taken: undefined, why: name };
    if (counter[1]) return { taken: count === 0n, why: `${name} = ${shown(count)}` };
    // `loop` counts down first, touching no flag, then looks.
    count = BigInt.asUintN(64, count - 1n);
    write(machine, view, count);
    const also = counter[2] && (counter[2].startsWith('n') ? !f.ZF : f.ZF);
    if (counter[2] && f.ZF === undefined && count !== 0n) return { taken: undefined, why: 'ZF' };
    return { taken: count !== 0n && also !== false, why: `${name} = ${shown(count)}${counter[2] && count !== 0n ? `, ZF = ${Number(f.ZF)}` : ''}` };
  }
  const at = CONDITIONS.findIndex((names) => names.split('|').includes(mnemonic.slice(1)));
  if (at < 0) return { taken: undefined, why: '' };
  const uses = TESTED[at >> 1];
  const holds = [f.OF, f.CF, f.ZF, either(f.CF, f.ZF), f.SF, f.PF, differ(f.SF, f.OF), either(f.ZF, differ(f.SF, f.OF))][at >> 1];
  const taken = holds === undefined ? undefined : holds !== Boolean(at & 1);
  const why = taken === undefined ? uses.filter((flag) => f[flag] === undefined).join(', ') : uses.map((flag) => `${flag} = ${f[flag] === undefined ? '?' : Number(f[flag])}`).join(', ');
  return { taken, why };
}

/* ---------------------------------------------------------------------------
 * The route
 * ------------------------------------------------------------------------ */

/** A listing cut into basic blocks, as the page carries it in `data-program`. */
export interface Program {
  /** Every instruction, in the order of the listing. */
  ins: string[];
  /** `first` and `count` are a run of `ins`. A block for a place outside the listing has none: `first` is -1. */
  blocks: { first: number; count: number; edges: number[]; name?: string }[];
  /** What a jump may name, a label or an address as `addressOf` writes it, and the block that starts there. */
  targets: Record<string, number>;
}
/** An instruction as a flipped bit left it. `bad`: the bytes are no instruction any more. */
export interface Patch {
  text: string;
  bad: boolean;
}
/** Where a route begins: the values of a `case`, or the blocks of a `path` written by hand. */
export type Start = { name: string; set: Record<string, string> } | { name: string; steps: number[]; crash: boolean };
export interface Route {
  /** The blocks passed, in order; a loop lists its blocks once per round. */
  blocks: number[];
  /** The instructions carried out. */
  ins: number[];
  /** The reasons, one per decision, and how it ended. `code` is in backticks. */
  notes: string[];
  end: 'return' | 'crash' | 'unknown' | 'loop' | 'outside';
  /** The instruction it stopped at, or -1. */
  at: number;
}

/** Blocks a walk passes before it is taken for a loop that does not end. */
export const LIMIT = 64;

/** The block a jump to `name` lands in, if the listing has it. */
export function targetOf(program: Program, name: string): number | undefined {
  if (Object.hasOwn(program.targets, name)) return program.targets[name];
  const address = addressOf(name);
  return address !== undefined && Object.hasOwn(program.targets, address) ? program.targets[address] : undefined;
}

/**
 * Walks the listing from its first instruction. The arrows of the drawing are fixed, so an
 * instruction a patch has turned into something else may only go where an arrow already goes;
 * anywhere else the walk stops and says so.
 */
export function run(program: Program, start: Start, patches: ReadonlyMap<number, Patch> = new Map()): Route {
  const { blocks } = program;
  const passed = [0];
  const done = new Set<number>();
  const notes: { text: string; times: number }[] = [];
  const say = (block: number, text: string) => {
    const full = `${blocks[block].name ? `${blocks[block].name}: ` : ''}${text}`;
    if (notes.at(-1)?.text === full) notes.at(-1)!.times++;
    else notes.push({ text: full, times: 1 });
  };
  const stop = (end: Route['end'], at: number): Route => ({
    blocks: passed,
    ins: [...done],
    notes: notes.map(({ text, times }) => (times > 1 ? `${text} (×${times})` : text)),
    end,
    at,
  });

  if ('steps' in start) {
    for (const block of start.steps) for (let i = 0; i < blocks[block].count; i++) done.add(blocks[block].first + i);
    passed.splice(0, 1, ...start.steps);
    const last = blocks[passed.at(-1)!];
    const names = start.steps.map((block) => blocks[block].name ?? '');
    notes.push({ text: `เส้นทางที่เขียนไว้: ${[...names, ...(start.crash ? ['✕ crash'] : [])].join(' → ')}`, times: 1 });
    return stop(start.crash ? 'crash' : 'return', start.crash ? last.first + last.count - 1 : -1);
  }

  const machine = boot(start.set);
  for (let block = 0; ; ) {
    const { first, count, edges } = blocks[block];
    if (!count) {
      say(block, 'ตรงนี้อยู่นอกโค้ดที่เห็น ต่อจากนี้ไม่รู้แล้ว');
      return stop('outside', -1);
    }
    // The block to go to when this one is left by a jump; the one below when it runs to its end.
    let to: number | undefined;
    let i = first;
    for (; i < first + count && to === undefined; i++) {
      done.add(i);
      const patch = patches.get(i);
      const text = patch?.text ?? program.ins[i];
      const code = `\`${text}\``;
      if (patch?.bad) {
        say(block, `พังที่ ${code} เพราะ byte ตรงนี้ไม่ใช่คำสั่งที่ทำงานได้แล้ว`);
        return stop('crash', i);
      }
      const flow = flowOf(text);
      if (flow.kind === 'crash' || flow.kind === 'return') {
        say(block, `${flow.kind === 'crash' ? 'พัง' : 'จบ'}ที่ ${code}`);
        return stop(flow.kind, i);
      }
      if (flow.kind === 'next') {
        step(machine, text);
        continue;
      }
      if (flow.kind === 'branch') {
        const { taken, why } = decide(machine, decode(text).mnemonic);
        if (taken === undefined) {
          say(block, `ไปต่อไม่ได้ที่ ${code} เพราะไม่รู้${why ? `ค่า ${why}` : 'ว่าคำสั่งนี้ดูอะไร'}`);
          return stop('unknown', i);
        }
        say(block, `${code} ${taken ? 'กระโดด' : 'ไม่กระโดด'} เพราะ ${why}`);
        if (!taken) continue;
      }
      to = flow.target === undefined ? undefined : targetOf(program, flow.target);
      if (to === undefined || !edges.includes(to)) {
        const reason = flow.target === undefined ? 'ไม่รู้ว่าจะกระโดดไปที่ไหน' : to === undefined ? `ไม่มี \`${flow.target}\` ในโค้ดนี้` : 'ในภาพไม่มีเส้นไปทางนั้น';
        say(block, `ไปต่อไม่ได้ที่ ${code} เพราะ${reason}`);
        return stop('unknown', i);
      }
    }
    if (to === undefined) {
      const below = blocks.findIndex((other) => other.first === first + count);
      if (below < 0 || !edges.includes(below)) {
        const last = `\`${patches.get(i - 1)?.text ?? program.ins[i - 1]}\``;
        say(block, below < 0 ? `โค้ดที่เห็นหมดแค่นี้ หลัง ${last} ไม่รู้แล้ว` : `ไปต่อไม่ได้หลัง ${last} เพราะในภาพไม่มีเส้นลงไป block ถัดไป`);
        return stop(below < 0 ? 'outside' : 'unknown', i - 1);
      }
      to = below;
    }
    if (passed.length >= LIMIT) {
      say(block, `ยังวนต่อ ตามมา ${LIMIT} block แล้วเลยหยุดไว้แค่นี้`);
      return stop('loop', i - 1);
    }
    passed.push(to);
    block = to;
  }
}

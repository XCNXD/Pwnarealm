import { FLAGS, addressOf, decode, flowOf, numberOf, run, targetOf, tokens, viewOf } from './asm.ts';
import type { Program, Start } from './asm.ts';
import { BlockError, card, h, inline, scrollable } from './shared.ts';
import type { Child, Hast, Meta, Page } from './shared.ts';

/**
 * ```graph: a listing of assembly drawn as a control-flow graph, the way IDA's graph view shows a
 * function. The author pastes the code; the boxes, the arrows and the route are worked out.
 *
 *   ```graph
 *   title: เช็คก่อนเรียก win              optional heading
 *   case eax เป็น 0: eax = 0              a scenario: what registers and flags hold at the start
 *   case eax เป็น 1: eax = 1              (`rcx = 0x10`, `al = 5`, `ZF = 1`, comma separated)
 *   path ทางลัด: check > skip             a route written by hand, label by label; `!` at the end is a crash
 *
 *   check:                                a line that is only `name:` is a label
 *       test eax, eax
 *       jz skip              @jz          `@id`: this instruction follows the ```bits block with that id
 *       call win             ; comment
 *   skip:
 *       ret
 *   ```
 *
 * ` ```asm graph ` is the same block, for whoever thinks of it as code first.
 *
 * The listing is Intel syntax, written by hand or pasted from `objdump -d -M intel` or from gdb's
 * `disassemble` and `x/i`. A pasted line loses its byte column; its address stays in a dim gutter
 * and is what the jumps of such a listing name.
 *
 * Basic blocks start at the first instruction, at every label, at every address a jump names and
 * after every jump, `ret` and `hlt`. A block that starts at a label, or at a jump's address
 * (`loc_401136`), has it for a header. The arrows come from the last instruction of each block: a
 * conditional jump has a green one to its target and a red one to the block below, `jmp X` a blue
 * one to X, `ret`, `hlt` and a jump through a register none, anything else a blue one to the block
 * below. A jump to an address outside the listing gets a small box of its own to point at.
 *
 * The route of a `case` is found by running the listing (src/lib/blocks/asm.ts), once here for the
 * first case, so the page shows it without a script. <pwn-graph> (src/scripts/graph.ts) runs it
 * again for the case the reader picks and for the instruction a flipped bit makes of a watched
 * line: the name the ```bits block gives the byte, whose first `code` is the new instruction. A
 * name without one, or no name, is a byte that is no instruction any more, and the route crashes
 * there. The arrows are never drawn again; a route that would need one that is not there stops.
 *
 * Everything is laid out here, in pixels.
 */

/** Green, red and blue: the jump taken, the jump not taken, and the only way on. */
type Kind = 'jump' | 'fall' | 'next';

interface Edge {
  from: number;
  to: number;
  kind: Kind;
}
/** One instruction of the listing. */
interface Ins {
  line: number;
  /** As it runs and as it is shown: without address, byte column and comment. */
  text: string;
  comment: string;
  /** As the listing printed it, without `0x` and leading zeros; empty in a listing written by hand. */
  address: string;
  labels: string[];
  /** The id of the ```bits block this instruction follows. */
  watch?: string;
}
interface Block {
  first: number;
  count: number;
  name?: string;
  /** A place a jump goes to that the listing does not show. */
  outside?: boolean;
}
interface Listing {
  title?: string;
  ins: Ins[];
  blocks: Block[];
  edges: Edge[];
  program: Program;
  starts: Start[];
}

const TITLE = /^title\s*:\s*(.+)$/i;
const START = /^(case|path)(?:\s+([^:]*?))?\s*:\s*(.*)$/i;
const LABEL = /^([\p{L}_.$@?][\p{L}\p{M}\p{N}_.$@?]*):$/u;
/** `0000000000401136 <main>:`, the line objdump puts above a function. */
const SYMBOL = /^(?:0x)?[0-9a-f]+\s+<([^>]+)>:$/i;
/** `  401136:  74 05   je 40113d <main+0x17>` and `=> 0x401136 <+4>:  je 0x40113d <main+11>`. */
const ADDRESS = /^(?:=>\s*)?((?:0x)?[0-9a-f]+)(?:\s+<[^>]*>)?:\s*(.*)$/i;
const BYTES = /^(?:[0-9a-f]{2}(?:\s+|$))+/i;
const DUMP = /^Dump of assembler code for function (.+?):$/i;
/** What a paste brings along: the command that was typed, objdump's headings, gdb's last line. */
const NOISE = /^(?:(?:pwndbg|gef)>|gef➤|\(gdb\)|\$ |End of assembler dump|Disassembly of section|\.\.\.$)|file format /i;
const MARK = /(?:^|\s)@(\S*)\s*$/;
const INSTRUCTION = /^(?:[a-z.][\w.]*|\(bad\))(?:\s|$)/i;
const ROUTES = 'เช่น case eax เป็น 0: eax = 0 หรือ path ทางลัด: check > skip';

/** `eax = 0, ZF = 1` as what the interpreter starts from. */
function valuesOf(text: string, line: number) {
  const set: Record<string, string> = {};
  for (const part of text.split(',').map((item) => item.trim())) {
    if (!part) continue;
    const [, name, written] = /^(\S+)\s*=\s*(\S+)$/.exec(part) ?? [];
    if (!name) throw new BlockError(line, `อ่าน "${part}" ไม่ออก เขียนเป็น ชื่อ = ค่า คั่นด้วย , เช่น eax = 0, ZF = 1`);
    const view = viewOf(name);
    const flag = FLAGS.find((known) => known === name.toUpperCase());
    if (!view && !flag) throw new BlockError(line, `ไม่รู้จัก ${name} ใส่ได้แค่ register เช่น rax, eax, al, r8d และ flag ${FLAGS.join(' ')}`);
    const value = numberOf(written);
    if (value === undefined) throw new BlockError(line, `อ่านค่าของ ${name} ไม่ออก เขียนเป็นเลข เช่น ${name} = ${view ? '0x10' : '1'}`);
    if (flag && value !== 0n && value !== 1n) throw new BlockError(line, `flag ${flag} เป็นได้แค่ 0 หรือ 1`);
    if (view && (value >= 1n << BigInt(view.bits) || value < -(1n << BigInt(view.bits - 1)))) {
      throw new BlockError(line, `${written} ใหญ่เกิน ${name} ซึ่งมีแค่ ${view.bits} bit`);
    }
    set[flag ?? name.toLowerCase()] = String(value);
  }
  return set;
}

function parse(source: string): Listing {
  let title: { line: number; text: string } | undefined;
  const ins: Ins[] = [];
  const labels = new Map<string, { line: number; at: number }>();
  const written: { line: number; kind: string; name: string; text: string }[] = [];
  let pending: string[] = [];
  const label = (name: string, line: number) => {
    if (labels.has(name)) throw new BlockError(line, `มี label ${name} อยู่แล้วที่บรรทัด ${labels.get(name)!.line} ตั้งชื่อใหม่`);
    labels.set(name, { line, at: ins.length });
    pending.push(name);
  };

  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (!text || NOISE.test(text)) continue;
    const heading = TITLE.exec(text);
    if (heading) {
      if (title) throw new BlockError(line, 'title: ใส่ได้ครั้งเดียว');
      title = { line, text: heading[1] };
      continue;
    }
    // `case:` and `path:` with nothing else are labels that happen to have those names.
    const start = START.exec(text);
    if (start && (start[2] || start[3])) {
      written.push({ line, kind: start[1].toLowerCase(), name: start[2] ?? '', text: start[3] });
      continue;
    }
    const named = DUMP.exec(text) ?? SYMBOL.exec(text) ?? LABEL.exec(text);
    if (named) {
      label(named[1], line);
      continue;
    }

    const pasted = ADDRESS.exec(text);
    const address = pasted ? BigInt(`0x${pasted[1].replace(/^0x/i, '')}`).toString(16) : '';
    const rest = pasted ? pasted[2].replace(BYTES, '') : text;
    // The second line of an instruction too long for objdump's byte column: bytes and nothing else.
    if (!rest) continue;
    // objdump writes its notes after `#`; a listing written by hand has only `;`.
    const cut = rest.search(pasted ? /;|\s#/ : /;/);
    let code = (cut < 0 ? rest : rest.slice(0, cut)).trim().replace(/\s+/g, ' ');
    const mark = MARK.exec(code);
    if (mark) code = code.slice(0, mark.index);
    const example = 'เขียนไว้ท้ายคำสั่ง เช่น jz skip @jz';
    if (/(?:^|\s)@/.test(code)) throw new BlockError(line, `@id ต้องอยู่ท้ายสุดของคำสั่ง และมีได้อันเดียว ${example}`);
    if (mark && !/^[a-z0-9-]+$/.test(mark[1])) throw new BlockError(line, `หลัง @ ต้องเป็น id ของ block bits ใช้ได้แค่ a-z 0-9 และ - ${example}`);
    if (mark && (!code || code.endsWith(':'))) throw new BlockError(line, `@id ใช้กับคำสั่งเท่านั้น ใส่กับ label หรือบรรทัดเปล่าไม่ได้ ${example}`);
    const percent = /%[a-z]\w*/i.exec(code);
    if (percent) {
      throw new BlockError(line, `ไม่รองรับ AT&T syntax (เจอ ${percent[0]}) ใช้แบบ Intel เช่น objdump -d -M intel หรือ set disassembly-flavor intel ใน gdb`);
    }
    if (!INSTRUCTION.test(code)) {
      const hint = /^\S+:\s/.test(code) ? ' label ต้องอยู่บรรทัดของตัวเอง' : '';
      throw new BlockError(line, `อ่านบรรทัดนี้ไม่ออก เขียนบรรทัดละคำสั่ง เช่น mov eax, 1 หรือ label เช่น check:${hint}`);
    }
    ins.push({ line, text: code, comment: cut < 0 ? '' : rest.slice(cut).trim(), address, labels: pending, watch: mark?.[1] });
    pending = [];
  }
  if (!ins.length) throw new BlockError(0, 'ยังไม่มีคำสั่ง วาง assembly แบบ Intel ลงไปได้เลย บรรทัดละคำสั่ง');

  // Where a jump may land: a label, or an address of the listing.
  const pasted = ins.some((one) => one.address);
  const places = new Map<string, number>();
  ins.forEach((one, at) => one.address && places.set(addressOf(one.address)!, at));
  for (const [name, { at }] of labels) places.set(name, at);
  /** What a jump names read as an address. In a listing written by hand `add` and `dead` are labels, not numbers. */
  const numberedOf = (target: string) => (pasted || /^(?:0x|\d)/i.test(target) ? addressOf(target) : undefined);
  /** The place a jump names, as `places` and `Program.targets` have it; a name that is no label and no address stays as written. */
  const keyOf = (target: string) => (places.has(target) ? target : (numberedOf(target) ?? target));

  const flows = ins.map((one) => flowOf(one.text));
  const leaders = new Set([0, ...labels.values()].map((value) => (typeof value === 'number' ? value : value.at)));
  const outside = new Map<string, string>();
  flows.forEach((flow, at) => {
    if (flow.kind !== 'next' && at + 1 < ins.length) leaders.add(at + 1);
    if (flow.target === undefined) return;
    const key = keyOf(flow.target);
    if (places.has(key)) return void leaders.add(places.get(key)!);
    const address = numberedOf(flow.target);
    if (address === undefined && !pasted) {
      const known = labels.size ? ` (มี ${[...labels.keys()].join(', ')})` : '';
      throw new BlockError(ins[at].line, `${decode(ins[at].text).mnemonic} ไปที่ ${flow.target} แต่ไม่มี label นี้ในโค้ด${known}`);
    }
    outside.set(key, address === undefined ? key : `loc_${address.slice(2)}`);
  });

  const starts = [...leaders].filter((at) => at < ins.length).sort((a, b) => a - b);
  const jumpedTo = new Set(flows.flatMap((flow) => (flow.target === undefined ? [] : (places.get(keyOf(flow.target)) ?? []))));
  const blocks: Block[] = starts.map((first, b) => ({
    first,
    count: (starts[b + 1] ?? ins.length) - first,
    name: ins[first].labels[0] ?? (jumpedTo.has(first) && ins[first].address ? `loc_${ins[first].address}` : undefined),
  }));
  // Labels after the last instruction, and then the places outside the listing.
  if (pending.length) blocks.push({ first: ins.length, count: 0, name: pending[0] });
  const targets = new Map<string, number>();
  for (const [key, at] of places) {
    const block = blocks.findIndex((one) => one.first === at);
    if (block >= 0) targets.set(key, block);
  }
  for (const [key, name] of outside) targets.set(key, blocks.push({ first: -1, count: 0, name, outside: true }) - 1);

  const edges: Edge[] = blocks.flatMap((block, from) => {
    if (!block.count) return [];
    const flow = flows[block.first + block.count - 1];
    const below = blocks.findIndex((other) => other.first === block.first + block.count);
    const down = (kind: Kind): Edge[] => (below < 0 ? [] : [{ from, to: below, kind }]);
    const jump = (kind: Kind): Edge[] => (flow.target === undefined ? [] : [{ from, to: targets.get(keyOf(flow.target))!, kind }]);
    if (flow.kind === 'return' || flow.kind === 'crash') return [];
    return flow.kind === 'jump' ? jump('next') : flow.kind === 'branch' ? [...down('fall'), ...jump('jump')] : down('next');
  });

  const program: Program = {
    ins: ins.map((one) => one.text),
    blocks: blocks.map((block, from) => ({
      first: block.first,
      count: block.count,
      edges: [...new Set(edges.filter((edge) => edge.from === from).map((edge) => edge.to))],
      name: block.name,
    })),
    targets: Object.fromEntries(targets),
  };

  const routes: Start[] = [];
  for (const { line, kind, name, text } of written) {
    if (routes.some((other) => other.name === name)) {
      throw new BlockError(line, name ? `มี case หรือ path ชื่อ ${name} อยู่แล้ว ตั้งชื่อใหม่` : `มีหลาย case หรือ path ต้องตั้งชื่อให้ทุกอัน ${ROUTES}`);
    }
    if (kind === 'case') {
      routes.push({ name, set: valuesOf(text, line) });
      continue;
    }
    const words = text.split('>').map((word) => word.trim());
    const crash = words.length > 1 && words.at(-1) === '!';
    if (crash) words.pop();
    if (words.some((word) => !word)) throw new BlockError(line, 'path ต้องเป็นชื่อ label คั่นด้วย > เช่น path: check > skip');
    if (words.includes('!')) throw new BlockError(line, '! ใส่ได้แค่ท้าย path และต้องมี label อยู่ข้างหน้า เช่น path: check > !');
    const steps = words.map((word) => {
      const named = blocks.findIndex((block) => block.name === word);
      const found = targetOf(program, word) ?? (named < 0 ? undefined : named);
      const known = blocks.flatMap((block) => block.name ?? []);
      if (found === undefined) throw new BlockError(line, `ไม่มี label ชื่อ ${word}${known.length ? ` (มี ${known.join(', ')})` : ''} path เดินได้เฉพาะ block ที่มีชื่อ`);
      return found;
    });
    steps.forEach((to, at) => {
      if (at && !program.blocks[steps[at - 1]].edges.includes(to)) {
        throw new BlockError(line, `ไม่มีเส้นจาก ${words[at - 1]} ไป ${words[at]} path เดินได้ตามเส้นในภาพเท่านั้น`);
      }
    });
    routes.push({ name, steps, crash });
  }
  const unnamed = routes.length > 1 && written.find((one) => !one.name);
  if (unnamed) throw new BlockError(unnamed.line, `มีหลาย case หรือ path ต้องตั้งชื่อให้ทุกอัน ${ROUTES}`);

  return { title: title?.text, ins, blocks, edges, program, starts: routes };
}

/* ---------------------------------------------------------------------------
 * Layout. All lengths are CSS pixels; src/styles/blocks/graph.css draws boxes with the same numbers.
 * ------------------------------------------------------------------------ */

/** The advance of one character of the code font at its size (JetBrains Mono, 13px). */
const CH = 7.8;
const LINE = 20;
/** The header of a box; the room above and below its code; its border, top and bottom together. */
const HEAD = 24;
const PAD_Y = 10;
const BORDER = 2;
const PAD_X = 12;
const MIN_WIDTH = 96;
/**
 * The room, in characters, a watched instruction gets for what a flipped bit may make of it:
 * `least` when its ```bits block is not on the page to say, and no more than `most` for a name
 * that is a sentence and not an instruction. What does not fit is cut short, and whole in the line's tip.
 */
const RESERVE = { least: 20, most: 34 };
/** Room between two boxes of a layer, between a box and an arrow passing it, and between two such arrows. */
const BESIDE = { boxes: 36, passing: 24, arrows: 14 };
/** From a box down to the first horizontal run of an arrow, and from the last one down to the next box. */
const STUB = 20;
const TRACK = 10;
const PORT = 18;
/** A sideways step shorter than this is taken out by sliding the port, where the box has room. */
const KINK = 12;
/** How much harder an arrow that skips layers pulls its two ends into line than an arrow between neighbours does. */
const STIFF = 4;
/** The weight of a passing node against the boxes of its layer, which are the ones to make way. */
const RIGID = 1000;
const MARGIN = 18;
const ARROW = 9;
const CORNER = 5;

/**
 * How many cells of the code font a text takes. Thai is drawn in a proportional fallback font:
 * marks above and below a letter take no room, the letters a little more than a cell.
 */
function cells(text: string) {
  let count = 0;
  for (const char of text) count += /\p{M}/u.test(char) ? 0 : char.codePointAt(0)! < 0x250 ? 1 : 1.2;
  return count;
}

interface Size {
  w: number;
  h: number;
}
type Point = [x: number, y: number];

/** A box, or the point where an arrow that skips a layer passes through it. */
interface Node extends Size {
  /** Centre. */
  x: number;
  rank: number;
  /** Place in its layer, from the left. */
  pos: number;
  passing: boolean;
  up: Node[];
  down: Node[];
  /** Where the arrows want this node: `offset` from the centre of `other`, each with its weight. */
  pulls: { other: Node; offset: number; weight: number }[];
}
interface Wire {
  edge: Edge;
  /** A back edge closes a loop: it climbs a lane beside the layers instead of running down through them. */
  back: boolean;
  /** Source, the passing nodes of the layers skipped, target. */
  chain: Node[];
  /** Its ports, from the centre of the source and of the target. */
  out: number;
  in: number;
  /** The x of every column it runs along: out of its box, each passing node (or the lane of a back edge), into its target. */
  xs: number[];
}
/** The part of an arrow inside one gap between layers: from `x[0]` across to `x[1]`. `up` says which ends reach the top of the gap. */
interface Run {
  wire: Wire;
  x: [number, number];
  up: [boolean, boolean];
  level: number;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Puts the nodes of a layer as near to where each wants to be as their widths allow, keeping their
 * order: the weighted least-squares answer, by pooling neighbours that would overlap (isotonic regression).
 */
function spread(layer: Node[], wanted: { x: number; weight: number }[], gap: (a: Node, b: Node) => number) {
  let offset = 0;
  const offsets = layer.map((node, i) => (offset += i ? gap(layer[i - 1], node) : 0));
  const pools: { sum: number; weight: number; count: number }[] = [];
  wanted.forEach(({ x, weight }, i) => {
    let pool = { sum: (x - offsets[i]) * weight, weight, count: 1 };
    while (pools.length && pools.at(-1)!.sum / pools.at(-1)!.weight > pool.sum / pool.weight) {
      const before = pools.pop()!;
      pool = { sum: before.sum + pool.sum, weight: before.weight + pool.weight, count: before.count + pool.count };
    }
    pools.push(pool);
  });
  let at = 0;
  for (const pool of pools) for (let n = 0; n < pool.count; n++, at++) layer[at].x = pool.sum / pool.weight + offsets[at];
}

/**
 * Layered drawing, top to bottom, as IDA does it:
 *
 *   1. A walk from the entry finds the back edges (the ones that close a loop); they take no part
 *      in the layering and are drawn last, around the side.
 *   2. A box sits one layer below the lowest box that points at it. An arrow that skips layers
 *      leaves a `passing` node in each, which keeps a column free for it.
 *   3. Layers are reordered by the average place of their neighbours, keeping the order with the
 *      fewest crossings.
 *   4. Arrows leave the bottom of a box and enter the top of another at ports of their own, in the
 *      order of where they go. Every node is then pulled to where its arrows would be straight, a
 *      layer at a time, until the picture settles; the passing nodes of one arrow move as one.
 *   5. In the gap between two layers each arrow that has to step sideways gets a track; tracks are
 *      ordered so that arrows cross as little as possible, and the gap is as tall as they need.
 */
function layout(sizes: Size[], edges: Edge[]) {
  const node = (size: Size, passing: boolean): Node => ({ ...size, x: 0, rank: 0, pos: 0, passing, up: [], down: [], pulls: [] });
  const nodes = sizes.map((size) => node(size, false));
  // Not taken before taken: the red arrow goes down the left, the green one down the right.
  const order: Kind[] = ['fall', 'next', 'jump'];
  const out = nodes.map((_, from) => edges.filter((edge) => edge.from === from).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)));

  const back = new Set<Edge>();
  const seen = new Uint8Array(nodes.length);
  const visit = (from: number) => {
    seen[from] = 1;
    for (const edge of out[from]) {
      if (seen[edge.to] === 1) back.add(edge);
      else if (!seen[edge.to]) visit(edge.to);
    }
    seen[from] = 2;
  };
  nodes.forEach((_, i) => seen[i] || visit(i));

  const ranks: number[] = [];
  const rankOf = (to: number): number =>
    (ranks[to] ??= Math.max(0, ...edges.filter((edge) => edge.to === to && !back.has(edge)).map((edge) => rankOf(edge.from) + 1)));

  // The first order of a layer is the order a walk from the entry meets its boxes and arrows in.
  const layers: Node[][] = [];
  const wires: Wire[] = [];
  const put = (item: Node, rank: number) => {
    item.rank = rank;
    (layers[rank] ??= []).push(item);
    return item;
  };
  const placed = new Set<number>();
  const place = (from: number) => {
    placed.add(from);
    put(nodes[from], rankOf(from));
    for (const edge of out[from]) {
      const wire: Wire = { edge, back: back.has(edge), chain: [nodes[from]], out: 0, in: 0, xs: [] };
      wires.push(wire);
      if (wire.back) continue;
      if (!placed.has(edge.to)) place(edge.to);
      for (let rank = rankOf(from) + 1; rank < rankOf(edge.to); rank++) wire.chain.push(put(node({ w: 0, h: 0 }, true), rank));
      wire.chain.push(nodes[edge.to]);
      for (let i = 1; i < wire.chain.length; i++) {
        wire.chain[i].up.push(wire.chain[i - 1]);
        wire.chain[i - 1].down.push(wire.chain[i]);
      }
    }
  };
  nodes.forEach((_, i) => placed.has(i) || place(i));
  for (const wire of wires) if (wire.back) wire.chain.push(nodes[wire.edge.to]);

  const number = (layer: Node[]) => layer.forEach((item, i) => (item.pos = i));
  const crossings = () => {
    let count = 0;
    for (const layer of layers) {
      const links = layer.flatMap((a) => a.down.map((b) => [a.pos, b.pos]));
      for (const [i, a] of links.entries()) for (const b of links.slice(i + 1)) if ((a[0] - b[0]) * (a[1] - b[1]) < 0) count++;
    }
    return count;
  };
  layers.forEach(number);
  let best = layers.map((layer) => [...layer]);
  let least = crossings();
  for (let round = 0; round < 8 && least; round++) {
    const down = round % 2 === 0;
    for (const layer of down ? layers : [...layers].reverse()) {
      const centre = new Map(layer.map((item) => [item, mean((down ? item.up : item.down).map((near) => near.pos).concat(item.pos))]));
      layer.sort((a, b) => centre.get(a)! - centre.get(b)!);
      number(layer);
    }
    const count = crossings();
    if (count < least) [least, best] = [count, layers.map((layer) => [...layer])];
  }
  layers.forEach((layer, rank) => {
    layer.splice(0, layer.length, ...best[rank]);
    number(layer);
  });
  // What the averages leave: two neighbours that would cross less the other way round.
  for (let better = least > 0; better; ) {
    better = false;
    for (const layer of layers) {
      for (let i = 0; i + 1 < layer.length; i++) {
        const swap = () => {
          [layer[i], layer[i + 1]] = [layer[i + 1], layer[i]];
          number(layer);
        };
        swap();
        const count = crossings();
        if (count < least) [least, better] = [count, true];
        else swap();
      }
    }
  }

  // Ports. The forward arrows of a box share the middle of its side; back edges, whose side is
  // not known before the boxes have an x, take the ports outside them later.
  const forward = wires.filter((wire) => !wire.back);
  const stepOf = (item: Node, end: 'out' | 'in') =>
    Math.min(PORT, (item.w - 2 * PAD_X) / wires.filter((wire) => wire.chain.at(end === 'out' ? 0 : -1) === item).length);
  for (const end of ['out', 'in'] as const) {
    for (const item of nodes) {
      const list = forward.filter((wire) => wire.chain.at(end === 'out' ? 0 : -1) === item);
      list.sort((a, b) => a.chain.at(end === 'out' ? 1 : -2)!.pos - b.chain.at(end === 'out' ? 1 : -2)!.pos);
      list.forEach((wire, i) => (wire[end] = (i - (list.length - 1) / 2) * stepOf(item, end)));
    }
  }

  // An arrow is straight when its two ports are above each other. One that skips layers pulls
  // harder, and its passing nodes all want the same x, so it runs straight past the layers between.
  for (const { chain, out: from, in: to } of forward) {
    const [source, target] = [chain[0], chain.at(-1)!];
    if (chain.length === 2) {
      source.pulls.push({ other: target, offset: to - from, weight: 1 });
      target.pulls.push({ other: source, offset: from - to, weight: 1 });
      continue;
    }
    source.pulls.push({ other: chain[1], offset: -from, weight: STIFF });
    target.pulls.push({ other: chain.at(-2)!, offset: -to, weight: STIFF });
    for (const passing of chain.slice(1, -1)) {
      passing.pulls.push({ other: source, offset: from, weight: STIFF }, { other: target, offset: to, weight: STIFF });
    }
  }
  const gap = (a: Node, b: Node) =>
    (a.w + b.w) / 2 + (a.passing && b.passing ? BESIDE.arrows : a.passing || b.passing ? BESIDE.passing : BESIDE.boxes);
  const wanted = (item: Node) => {
    const weight = item.pulls.reduce((sum, pull) => sum + pull.weight, 0);
    // A box no arrow reaches goes wherever its neighbours leave room.
    if (!weight) return { x: item.x, weight: 0.01 };
    const x = item.pulls.reduce((sum, pull) => sum + pull.weight * (pull.other.x + pull.offset), 0) / weight;
    // It is the boxes that make way for an arrow passing their layer; the arrow would get a step otherwise.
    return { x, weight: item.passing ? RIGID : weight };
  };
  for (let round = 0; round < 60; round++) {
    for (const layer of round % 2 ? [...layers].reverse() : layers) spread(layer, layer.map(wanted), gap);
  }
  for (const item of layers.flat()) item.x = Math.round(item.x);
  // Rounding, or two arrows after one column, can leave a passing arrow a few pixels out of line
  // from one layer to the next; it goes back in line where its neighbours leave room.
  for (const { chain } of forward) {
    for (const [i, item] of chain.entries()) {
      if (i < 2 || i === chain.length - 1) continue;
      const { x } = chain[i - 1];
      const [before, after] = [layers[item.rank][item.pos - 1], layers[item.rank][item.pos + 1]];
      const room = (!before || x - before.x >= gap(before, item)) && (!after || after.x - x >= gap(item, after));
      if (Math.abs(x - item.x) <= KINK && room) item.x = x;
    }
  }

  // Back edges climb a lane beside the layers they span, on the side nearer to both ends. Short
  // loops first, so a loop inside another takes the inner lane.
  const left = layers.map((layer) => Math.min(...layer.map((item) => item.x - item.w / 2)));
  const right = layers.map((layer) => Math.max(...layer.map((item) => item.x + item.w / 2)));
  const span = ({ chain }: Wire) => chain[0].rank - chain[1].rank;
  const lanes: { wire: Wire; x: number; side: number; top: number; bottom: number }[] = [];
  for (const wire of wires.filter((wire) => wire.back).sort((a, b) => span(a) - span(b))) {
    const [from, to] = wire.chain;
    const [top, bottom] = [to.rank, from.rank];
    const low = Math.min(...left.slice(top, bottom + 1));
    const high = Math.max(...right.slice(top, bottom + 1));
    const side = from.x + to.x - 2 * low <= 2 * high - from.x - to.x ? -1 : 1;
    let x = side < 0 ? low - BESIDE.passing : high + BESIDE.passing;
    for (const lane of lanes) {
      if (lane.side !== side || lane.top > bottom + 1 || top > lane.bottom + 1) continue;
      x = side < 0 ? Math.min(x, lane.x - BESIDE.arrows) : Math.max(x, lane.x + BESIDE.arrows);
    }
    lanes.push({ wire, x, side, top, bottom });
  }
  // The outer port of a box goes to the inner lane, or the two arrows would cross on their way out.
  for (const end of ['out', 'in'] as const) {
    for (const item of nodes) {
      const mine = (wire: Wire) => wire.chain.at(end === 'out' ? 0 : -1) === item;
      const around = lanes.filter((lane) => mine(lane.wire)).sort((a, b) => a.side - b.side || b.x - a.x);
      const before = around.filter((lane) => lane.side < 0);
      const count = forward.filter(mine).length;
      const middle = count ? before.length + (count - 1) / 2 : (around.length - 1) / 2;
      around.forEach((lane, i) => (lane.wire[end] = ((lane.side < 0 ? i : i + count) - middle) * stepOf(item, end)));
    }
  }
  for (const wire of wires) {
    const [source, target] = [wire.chain[0], wire.chain.at(-1)!];
    const between = wire.back ? [lanes.find((lane) => lane.wire === wire)!.x] : wire.chain.slice(1, -1).map((item) => item.x);
    wire.xs = [Math.round(source.x + wire.out), ...between, Math.round(target.x + wire.in)];
  }
  // A step sideways of a few pixels reads as a mistake. Where the box has room, the port slides to take it out.
  for (const wire of forward) {
    for (const end of ['out', 'in'] as const) {
      const [at, beside, item] = end === 'out' ? [0, 1, wire.chain[0]] : [wire.xs.length - 1, wire.xs.length - 2, wire.chain.at(-1)!];
      const x = wire.xs[beside];
      const others = wires.filter((other) => other !== wire && other.chain.at(end === 'out' ? 0 : -1) === item).map((other) => other.xs.at(end === 'out' ? 0 : -1)!);
      const fits = Math.abs(x - item.x) <= item.w / 2 - PAD_X && others.every((other) => Math.abs(other - x) >= PORT / 2);
      if (x !== wire.xs[at] && Math.abs(x - wire.xs[at]) <= KINK && fits) wire.xs[at] = x;
    }
    // What rounding left, a pixel or two, is not worth two corners.
    for (let i = 1; i < wire.xs.length; i++) if (Math.abs(wire.xs[i] - wire.xs[i - 1]) <= 2) wire.xs[i] = wire.xs[i - 1];
  }

  // gaps[0] is above the first layer, gaps[r + 1] below layer r.
  const gaps: Run[][] = [...layers, 0].map(() => []);
  for (const wire of wires) {
    const { xs } = wire;
    const first = wire.chain[0].rank + 1;
    if (wire.back) {
      gaps[first].push({ wire, x: [xs[0], xs[1]], up: [true, true], level: 0 });
      gaps[wire.chain[1].rank].push({ wire, x: [xs[1], xs[2]], up: [false, false], level: 0 });
    } else {
      for (let i = 0; i + 1 < xs.length; i++) gaps[first + i].push({ wire, x: [xs[i], xs[i + 1]], up: [true, false], level: 0 });
    }
  }
  const within = (x: number, run: Run, margin = 0) => x >= Math.min(...run.x) - margin && x <= Math.max(...run.x) + margin;
  /** How often two runs cross when `upper` has the higher track: an end crosses the other run if it has to pass its track. */
  const crossed = (upper: Run, lower: Run) =>
    upper.x.filter((x, i) => !upper.up[i] && within(x, lower)).length + lower.x.filter((x, i) => lower.up[i] && within(x, upper)).length;
  const heights = gaps.map((runs, at) => {
    const stacked: Run[] = [];
    for (const run of runs.filter((run) => run.x[0] !== run.x[1])) {
      const costs = [...stacked, run].map((_, place) =>
        stacked.reduce((sum, other, i) => sum + (i < place ? crossed(other, run) : crossed(run, other)), 0),
      );
      stacked.splice(costs.indexOf(Math.min(...costs)), 0, run);
    }
    // Runs that are clear of each other share a track.
    let tracks = 0;
    stacked.forEach((run, i) => {
      const above = stacked
        .slice(0, i)
        .filter((other) => other.x.some((x) => within(x, run, BESIDE.arrows)) || run.x.some((x) => within(x, other, BESIDE.arrows)));
      run.level = Math.max(0, ...above.map((other) => other.level + 1));
      tracks = Math.max(tracks, run.level + 1);
    });
    const outer = at === 0 || at === gaps.length - 1;
    return tracks || !outer ? 2 * STUB + Math.max(0, tracks - 1) * TRACK : 0;
  });

  const tops: number[] = [];
  const gapTops: number[] = [MARGIN];
  layers.forEach((layer, rank) => {
    tops[rank] = gapTops[rank] + heights[rank];
    gapTops[rank + 1] = tops[rank] + Math.max(...layer.map((item) => item.h));
  });
  const trackOf = (at: number, wire: Wire) => gapTops[at] + STUB + gaps[at].find((run) => run.wire === wire)!.level * TRACK;

  const shift = MARGIN - Math.min(...left, ...lanes.map((lane) => lane.x));
  const lines = wires.map((wire) => {
    const { xs } = wire;
    const [from, to] = [wire.chain[0], wire.chain.at(-1)!];
    const points: Point[] = [[xs[0], tops[from.rank] + from.h]];
    if (wire.back) {
      const [below, above] = [trackOf(from.rank + 1, wire), trackOf(to.rank, wire)];
      points.push([xs[0], below], [xs[1], below], [xs[1], above], [xs[2], above]);
    } else {
      for (let i = 0; i + 1 < xs.length; i++) {
        if (xs[i] === xs[i + 1]) continue;
        const y = trackOf(from.rank + 1 + i, wire);
        points.push([xs[i], y], [xs[i + 1], y]);
      }
    }
    points.push([xs.at(-1)!, tops[to.rank]]);
    return { edge: wire.edge, points: points.map(([x, y]): Point => [x + shift, y]) };
  });

  return {
    width: Math.max(...right, ...lanes.map((lane) => lane.x)) + shift + MARGIN,
    height: gapTops.at(-1)! + heights.at(-1)! + MARGIN,
    boxes: nodes.map((item) => ({ x: item.x - item.w / 2 + shift, y: tops[item.rank], w: item.w, h: item.h })),
    lines,
  };
}

/** The line of an arrow, with its corners rounded, up to the base of its head; and the head, a triangle on the box. */
function trace(points: Point[]) {
  const [tipX, tipY] = points.at(-1)!;
  const line = [...points.slice(0, -1), [tipX, tipY - ARROW] as Point];
  let d = `M${line[0][0]} ${line[0][1]}`;
  for (let i = 1; i < line.length - 1; i++) {
    const [[px, py], [x, y], [nx, ny]] = [line[i - 1], line[i], line[i + 1]];
    const [before, after] = [Math.hypot(x - px, y - py), Math.hypot(nx - x, ny - y)];
    const r = Math.min(CORNER, before / 2, after / 2);
    d += r
      ? `L${x + ((px - x) / before) * r} ${y + ((py - y) / before) * r}Q${x} ${y} ${x + ((nx - x) / after) * r} ${y + ((ny - y) / after) * r}`
      : `L${x} ${y}`;
  }
  const [endX, endY] = line.at(-1)!;
  return { d: `${d}L${endX} ${endY}`, head: `M${tipX} ${tipY}l-4 ${-ARROW}h8z` };
}

/* ---------------------------------------------------------------------------
 * Drawing
 * ------------------------------------------------------------------------ */

/**
 * The room a watched line needs for what a byte's name in a ```bits block turns it into: its first
 * `code`, an instruction, in full; or else its words, up to a point.
 */
function roomFor(name: string) {
  const code = /`([^`]+)`/.exec(name)?.[1];
  return code ? cells(code) : Math.min(RESERVE.most, cells(inline(name).map((node) => node.value ?? '').join('')));
}

export function render(source: string, meta: Meta, page: Page): Hast {
  const { title, ins, blocks, edges, program, starts } = parse(source);
  const isTarget = (word: string) => targetOf(program, word) !== undefined;
  const paint = (text: string): Child[] => tokens(text, isTarget).map((token) => (token.kind ? h('span', { className: [`gr-${token.kind}`] }, token.text) : token.text));

  // A box is as wide as its longest line can get, so nothing moves when a flipped bit rewrites one.
  const gutter = Math.max(0, ...ins.map((one) => one.address.length));
  const widthOf = (one: Ins) => {
    const names = one.watch === undefined ? undefined : page.bits.get(one.watch);
    const patched = one.watch === undefined ? 0 : names ? Math.max(cells('(bad)'), ...[...names.values()].map(roomFor)) : RESERVE.least;
    return (gutter ? gutter + 2 : 0) + Math.max(cells(one.text), patched) + (one.comment ? cells(one.comment) + 1 : 0);
  };
  const sizes = blocks.map((block) => {
    const lines = ins.slice(Math.max(0, block.first), Math.max(0, block.first) + block.count);
    const widest = Math.max(block.name ? cells(block.name) + 1 : 0, ...lines.map(widthOf));
    return {
      // Two pixels to spare: a line that is a hair wider than counted would be cut short.
      w: Math.max(MIN_WIDTH, 2 * Math.ceil((widest * CH) / 2 + 1) + 2 * PAD_X),
      h: BORDER + (block.name ? HEAD : 0) + (block.count ? PAD_Y + block.count * LINE : 0),
    };
  });
  const { width, height, boxes, lines } = layout(sizes, edges);

  // What the page shows before, or without, the script: the listing as written and the route of the first case.
  const route = starts.length ? run(program, starts[0]) : undefined;
  const passed = new Set(route?.blocks);
  const done = new Set(route?.ins);
  const walked = (edge: Edge) => route?.blocks.some((block, at) => block === edge.from && route.blocks[at + 1] === edge.to);
  const mark = (on: boolean | undefined) => on && { dataOn: '' };
  const ended = route && ['crash', 'unknown', 'loop'].includes(route.end) ? route.end : undefined;

  /** One instruction: its address, if the listing has them, its words, its comment. Drawn twice, in its box and in the code view. */
  const line = (one: Ins, i: number) =>
    h(
      'div',
      { className: ['gr-ins'], dataI: String(i), ...(one.watch !== undefined && { dataWatch: one.watch }), ...mark(done.has(i)), ...(ended && route?.at === i && { dataStop: ended }) },
      gutter > 0 && h('span', { className: ['gr-addr'] }, `${one.address.padStart(gutter)}  `),
      h('span', { className: ['gr-text'] }, paint(one.text)),
      one.comment && h('span', { className: ['gr-com'] }, ` ${one.comment}`),
    );
  const linesOf = (block: Block) => ins.slice(Math.max(0, block.first), Math.max(0, block.first) + block.count).map((one, n) => line(one, block.first + n));

  const drawn = lines.map(({ edge, points }) => {
    const { d, head } = trace(points);
    return h(
      'g',
      { className: ['gr-wire'], dataKind: edge.kind, dataFrom: String(edge.from), dataTo: String(edge.to), ...mark(walked(edge)) },
      // A line this thin is hard to point at; the wide one under it, which nobody sees, is what the pointer finds.
      h('path', { className: ['gr-hit'], d }),
      h('path', { className: ['gr-run'], d }),
      h('path', { className: ['gr-tip'], d: head }),
    );
  });

  const boxesDrawn = blocks.map((block, b) => {
    const { x, y, w, h: tall } = boxes[b];
    // The button is for the keyboard; a pointer may press anywhere on the box. A box without a name has one too, unseen.
    const pick = { type: 'button', ariaPressed: 'false', title: 'ดูเส้นที่เข้าและออกจาก block นี้' };
    return h(
      'div',
      {
        className: ['gr-block'],
        dataBlock: String(b),
        ...(block.name && { dataName: block.name }),
        ...(block.outside && { dataOutside: '' }),
        style: `left:${x}px;top:${y}px;width:${w}px;height:${tall}px`,
        ...mark(passed.has(b)),
        ...(ended && route?.blocks.at(-1) === b && { dataEnd: ended }),
      },
      block.name
        ? h('div', { className: ['gr-head'] }, h('button', { ...pick, className: ['gr-name'] }, `${block.name}:`))
        : h('button', { ...pick, className: ['gr-name', 'gr-anon'], ariaLabel: `block ที่ ${b + 1}` }),
      block.count > 0 && h('div', { className: ['gr-code'] }, linesOf(block)),
    );
  });

  const button = (props: Record<string, unknown>, label: string) => h('button', { type: 'button', className: ['blk-btn'], ...props }, label);
  const zoom = (how: string, label: string, text: string) => button({ dataGrZoom: how, ariaLabel: label, title: label }, text);
  const named = starts.length > 1 || Boolean(starts[0]?.name);

  return h(
    'pwn-graph',
    {
      dataProgram: JSON.stringify({ ...program, starts, watch: Object.fromEntries(ins.flatMap((one, i) => (one.watch === undefined ? [] : [[i, one.watch]]))) }),
    },
    card(
      {
        kind: 'graph',
        title: title ?? meta.title ?? 'Graph view',
        actions: [
          // The two faces of one listing, as the space bar switches them in IDA.
          h(
            'span',
            { className: ['gr-faces'], role: 'group', ariaLabel: 'มุมมอง' },
            button({ dataGrFace: 'graph', ariaPressed: 'true' }, 'Graph'),
            button({ dataGrFace: 'code', ariaPressed: 'false' }, 'โค้ด'),
          ),
          zoom('out', 'ย่อ', '−'),
          zoom('in', 'ขยาย', '+'),
          zoom('fit', 'ย่อให้เห็นทั้งภาพ', 'พอดี'),
        ],
      },
      named &&
        h(
          'div',
          { className: ['gr-tools'], dataPagefindIgnore: true },
          h(
            'div',
            { className: ['gr-tabs'], role: 'group', ariaLabel: starts.some((start) => 'set' in start) ? 'กรณี' : 'เส้นทาง' },
            starts.map((start, at) =>
              h('button', { type: 'button', className: ['gr-tab'], dataCase: String(at), ariaPressed: String(at === 0) }, start.name || 'เส้นทาง'),
            ),
          ),
        ),
      h(
        'div',
        { className: ['gr-view'], ...scrollable('graph ของ assembly') },
        h(
          'div',
          { className: ['gr-sizer'], style: `width:${width}px;height:${height}px` },
          h(
            'div',
            { className: ['gr-canvas'], style: `width:${width}px;height:${height}px`, ...(route && { dataRoute: '' }) },
            h('svg', { className: ['gr-wires'], viewBox: `0 0 ${width} ${height}`, width: String(width), height: String(height), ariaHidden: 'true' }, drawn),
            boxesDrawn,
          ),
        ),
      ),
      // The same listing as text. The script shows one or the other; the page search has read the boxes already.
      h(
        'div',
        { className: ['gr-list'], hidden: true, ...scrollable('โค้ดทั้งหมด'), dataPagefindIgnore: true, ...(route && { dataRoute: '' }) },
        blocks.flatMap((block) => (block.outside ? [] : [block.name && h('div', { className: ['gr-label'] }, `${block.name}:`), ...linesOf(block)])),
      ),
      // A live region: a screen reader says why the route goes where it goes when a case or a flipped bit changes it.
      route && h('ol', { className: ['gr-route'], ariaLive: 'polite', dataPagefindIgnore: true }, route.notes.map((note) => h('li', {}, inline(note)))),
    ),
  );
}

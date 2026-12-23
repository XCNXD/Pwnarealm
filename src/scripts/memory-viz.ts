/**
 * <pwn-memory>: an animated memory diagram written as text inside a ```memory fence.
 * src/lib/blocks/memory.ts describes that text and reads it; this file draws what it read.
 *
 * The element parses its own text, so the editor's live preview needs no extra wiring:
 * putting the HTML into the page is enough.
 *
 * With the keyboard: Tab lands on one cell of a diagram, ↑ and ↓ move between its cells (as do
 * ← and → when it has no steps), and ← and → change the step from anywhere inside it.
 */
import { BlockError } from '../lib/blocks/shared.ts';
import { STOPS, bytesOf, hex, inputText, parse, pour, rowBytes } from '../lib/blocks/memory.ts';
import type { CellState, Diagram, Frame, Group, Input, State } from '../lib/blocks/memory.ts';

const STEP_MS = 1800;
/** Horizontal room, in px, that one frame bracket and its label take beside the rows. */
const FRAME_SLOT = 44;
/** Distance, in px, between two arrow arcs that run side by side. */
const LANE = 12;
/** Length of an arrowhead, in px. */
const HEAD = 7;

/**
 * Arrows between two cells of one group run as arcs beside it. Each arc takes the first lane that
 * no arc it overlaps holds, short arcs first, so they nest instead of crossing.
 */
function lanesOf(state: State, groups: Group[]) {
  const lanes = new Map<string, number>();
  for (const group of groups) {
    const arcs = [...state.arrows]
      .flatMap(([from, { to }]) => {
        const ends = [group.cells.indexOf(from), group.cells.indexOf(to)];
        return ends.includes(-1) ? [] : [{ from, low: Math.min(...ends), high: Math.max(...ends), lane: 0 }];
      })
      .sort((a, b) => a.high - a.low - (b.high - b.low));
    arcs.forEach((arc, i) => {
      // Arcs that only share a cell overlap too: one arrives where the other leaves.
      const beside = arcs.slice(0, i).filter((other) => other.low <= arc.high && arc.low <= other.high);
      while (beside.some((other) => other.lane === arc.lane)) arc.lane++;
      lanes.set(arc.from, arc.lane);
    });
  }
  return lanes;
}

/** Where an arrow touches a cell, and the direction that leads away from the cell there. */
interface Anchor {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

const fix = (value: number) => Math.round(value * 10) / 10;

/** A squared-off U from a cell out to its lane and back to another; under byte boxes it is the same shape lying down. */
function arc(a: Anchor, b: Anchor, lane: number) {
  const under = a.ny === 1;
  const at = (u: number, v: number) => (under ? `${fix(v)} ${fix(u)}` : `${fix(u)} ${fix(v)}`);
  const [au, av, bu, bv] = under ? [a.y, a.x, b.y, b.x] : [a.x, a.y, b.x, b.y];
  const far = Math.max(au, bu) + 13 + lane * LANE;
  const turn = Math.sign(bv - av) * Math.min(6, Math.abs(bv - av) / 2);
  return `M${at(au, av)}L${at(far - 6, av)}Q${at(far, av)} ${at(far, av + turn)}L${at(far, bv - turn)}Q${at(far, bv)} ${at(far - 6, bv)}L${at(bu + HEAD - 1, bv)}`;
}

/** A curve between cells of different groups that leaves and arrives square to their edges. */
function curve(a: Anchor, b: Anchor) {
  const reach = Math.max(16, Math.min(56, Math.hypot(b.x - a.x, b.y - a.y) * 0.4));
  const x = b.x + b.nx * (HEAD - 1);
  const y = b.y + b.ny * (HEAD - 1);
  return `M${fix(a.x)} ${fix(a.y)}C${fix(a.x + a.nx * reach)} ${fix(a.y + a.ny * reach)} ${fix(x + b.nx * reach)} ${fix(y + b.ny * reach)} ${fix(x)} ${fix(y)}`;
}

/** The arrowhead: a triangle whose point touches the cell. */
function headAt(tip: Anchor) {
  const x = tip.x + tip.nx * HEAD;
  const y = tip.y + tip.ny * HEAD;
  const half = HEAD / 2;
  return `M${fix(tip.x)} ${fix(tip.y)}L${fix(x + tip.ny * half)} ${fix(y + tip.nx * half)}L${fix(x - tip.ny * half)} ${fix(y - tip.nx * half)}Z`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, className: string): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  node.setAttribute('class', className);
  return node;
}

function button(className: string, label: string, title: string, run: () => void) {
  const b = el('button', className, label);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', run);
  return b;
}

/** Plain text with `code` spans, as DOM nodes. */
function inline(text: string): Node[] {
  return text.split('`').map((part, i) => (i % 2 ? el('code', '', part) : document.createTextNode(part)));
}

const valueOf = (cell: CellState) => cell.tokens.map((t) => t.text).join(' ');

/** The characters behind a row of hex bytes (dots for unprintable ones); empty for anything else. */
function ascii(texts: string[]) {
  return rowBytes(texts)?.map((byte) => (byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.')).join('') ?? '';
}

/** What a debugger would tell you about a value: its ASCII, and the number behind little-endian bytes. */
function decode(cell: CellState): string[] {
  const texts = cell.tokens.map((t) => t.text);
  const chars = ascii(texts);
  if (chars) {
    const facts = [`ASCII "${chars}"`];
    if (texts.length <= 8) facts.push(`little endian = 0x${[...texts].reverse().join('').toLowerCase()}`);
    return facts;
  }
  // A `0x…` number: the bytes of its stack slot, the same ones a playground writes over.
  const bytes = bytesOf(cell);
  return bytes ? [`ใน memory (little endian): ${bytes.map(hex).join(' ')}`] : [];
}

const POINTER_HUES: Record<string, string> = { rsp: 'var(--mv-gold)', esp: 'var(--mv-gold)', rbp: 'var(--mv-blue)', ebp: 'var(--mv-blue)', rip: 'var(--mv-green)', eip: 'var(--mv-green)' };
const OTHER_HUES = ['oklch(0.72 0.15 310)', 'oklch(0.78 0.12 200)', 'oklch(0.75 0.15 20)'];

interface CellView {
  root: HTMLElement;
  value: HTMLElement;
  ascii: HTMLElement;
  note: HTMLElement;
  /** In a `bytes` group, where chips and arrows go under the boxes instead of beside the row. */
  under: boolean;
  /** Px its group keeps free for arrows, between the cells and whatever lies further out. */
  room: number;
  /** What the value currently shows, to tell which tokens a step changes. */
  texts: string[];
  shown: string;
}
interface ArrowView {
  root: SVGGElement;
  line: SVGPathElement;
  head: SVGPathElement;
  /** Target and colour on screen; when they differ from the state's, the arrow draws itself again. */
  shown: string;
}
/** The controls of a playground. */
interface Entry {
  field: HTMLInputElement;
  slider: HTMLInputElement;
  stats: HTMLElement;
}

/** A new arrow grows out of its source; the head appears as the line arrives. */
function draw({ line, head }: ArrowView) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  line.animate({ strokeDasharray: ['1', '1'], strokeDashoffset: ['1', '0'] }, { duration: 450, easing: 'ease-out' });
  head.animate({ opacity: [0, 0, 1], offset: [0, 0.8, 1] }, 450);
}

/** Numbers the details line of each diagram, for the cells to name it as their description. */
let inspectIds = 0;

class PwnMemory extends HTMLElement {
  #diagram!: Diagram;
  #step = 0;
  #timer = 0;
  #selected = '';
  /** The one cell Tab stops at. Focus and the arrow keys move it, so a diagram is one stop, not one per cell. */
  #roving = '';
  #cells = new Map<string, CellView>();
  #chips = new Map<string, HTMLElement>();
  /** By the cell each arrow starts at. */
  #arrows = new Map<string, ArrowView>();
  /** Per state: the lane of every arrow that stays inside its group. */
  #lanes: Map<string, number>[] = [];
  /** `offset` is where the bracket starts, measured from the right edge of its rows. */
  #frames: { frame: Frame; node: HTMLElement; offset: number }[] = [];
  /** Lines of the linked code block, by the number a `line:` refers to. */
  #codeLines = new Map<number, HTMLElement>();
  #stage!: HTMLElement;
  #inspect!: HTMLElement;
  #caption!: HTMLElement;
  /** The caption on screen; an unchanged one is left alone so it is not announced twice. */
  #said?: string;
  #count!: HTMLElement;
  #segments: HTMLButtonElement[] = [];
  #prev!: HTMLButtonElement;
  #next!: HTMLButtonElement;
  #play!: HTMLButtonElement;
  #entry?: Entry;
  /** Playground only: the starting state with the reader's input written into it. */
  #live?: State;
  /** Playground only: index of the rule the input meets, -1 for none. */
  #verdict = -1;
  /** Width one pointer chip gets in the gutter. */
  #slot = 0;
  /** Stage width the reserved heights were measured at. */
  #width = 0;
  #following = 0;
  #resize = new ResizeObserver(() => {
    if (this.#stage.clientWidth === this.#width) this.#place(false);
    else this.#reserve();
  });

  connectedCallback() {
    const source = this.querySelector(':scope > pre');
    if (!source) {
      // Already built and only moved in the document.
      if (this.#stage) this.#resize.observe(this.#stage);
      return;
    }
    this.querySelector('.mv-error')?.remove();
    try {
      this.#diagram = parse(source.textContent ?? '');
      this.#build(this.#linkedCode());
    } catch (err) {
      if (!(err instanceof BlockError)) throw err;
      this.prepend(el('p', 'mv-error', `memory: บรรทัด ${err.line}: ${err.message}`));
      return;
    }
    // A step named in the address is `arrive`'s to open: during a page navigation the address is still the old one here.
    this.#step = Math.min(this.#remembered(), this.#diagram.states.length - 1);
    this.#reserve();
    this.#resize.observe(this.#stage);
  }

  disconnectedCallback() {
    clearInterval(this.#timer);
    cancelAnimationFrame(this.#following);
    this.#resize.disconnect();
  }

  /** Jump to a step from outside: a link in the text, or a line of the linked code. */
  goTo(step: number) {
    if (!this.#stage) return;
    this.#stop();
    this.#show(Math.max(0, Math.min(step, this.#diagram.states.length - 1)), true);
  }

  /**
   * Put bytes into a playground from outside: the payload block's "ลองใส่ใน memory".
   * False when this diagram takes no input, so the caller can say so.
   */
  fill(bytes: Uint8Array) {
    if (!this.#entry) return false;
    this.#entry.field.value = inputText(bytes);
    this.#show(0, true);
    return true;
  }

  /** In a playground the field is where the reader carries on, so focus goes there. */
  focus(options?: FocusOptions) {
    if (this.#entry) this.#entry.field.focus(options);
    else super.focus(options);
  }

  // The editor's preview re-creates the diagram on every keystroke and reloads after each save;
  // there, and only there, it reopens on the step being worked on instead of rewinding.
  get #memoryKey() {
    return `pwn-memory:${location.pathname}:${[...document.querySelectorAll('pwn-memory')].indexOf(this)}`;
  }
  #remembered() {
    return window.parent === window ? 0 : Number(sessionStorage.getItem(this.#memoryKey)) || 0;
  }

  get #state() {
    return this.#live ?? this.#diagram.states[this.#step];
  }
  /** What the cells held before: at the previous step, or in a playground before any input. */
  get #before() {
    if (this.#live) return this.#diagram.states[0];
    return this.#step > 0 ? this.#diagram.states[this.#step - 1] : undefined;
  }

  /** The Expressive Code block right above, when the diagram asks to be linked to it. */
  #linkedCode() {
    if (!this.#diagram.linksCode) return;
    const above = this.previousElementSibling;
    if (!above?.classList.contains('expressive-code')) {
      throw new BlockError(1, 'code: above ต้องมี code block อยู่ติดด้านบนของ memory block นี้');
    }
    return above as HTMLElement;
  }

  #build(code: HTMLElement | undefined) {
    const d = this.#diagram;
    const last = d.states.length - 1;
    // Clicking anywhere in the diagram gives the arrow keys a place to land. Tab goes to a cell
    // instead, and a playground has its field.
    if (!d.input) this.tabIndex = -1;
    this.setAttribute('role', 'group');
    if (d.title) this.setAttribute('aria-label', d.title);
    if (d.id) this.dataset.id = d.id;

    const bar = el('div', 'mv-bar');
    this.#count = el('span', 'mv-count');
    bar.append(el('span', 'mv-title', d.title || 'memory'), this.#count);

    this.#stage = el('div', 'mv-stage');
    this.#stage.addEventListener('scroll', () => this.#cue(), { passive: true });
    this.#inspect = el('div', 'mv-inspect');
    this.#inspect.id = `mv-inspect-${++inspectIds}`;
    this.#lanes = d.states.map((state) => lanesOf(state, d.groups));
    for (const group of d.groups) {
      const section = el('section', `mv-group ${group.bytes ? 'mv-bytes' : 'mv-rows'}`);
      const body = el('div', 'mv-body');
      // Room for the pointer chips: as many slots as ever point at one cell of this group.
      const slots = Math.max(
        0,
        ...d.states.flatMap((s) => group.cells.map((id) => [...s.pointers.values()].filter((target) => target === id).length)),
      );
      const room = this.#arrowRoom(group);
      section.style.setProperty('--slots', String(slots));
      section.style.setProperty('--frames', String(group.frames.length));
      section.style.setProperty('--arrow-room', `${room}px`);
      for (const id of group.cells) {
        const view: CellView = {
          root: el('div', 'mv-cell'),
          value: el('span', 'mv-value'),
          ascii: el('span', 'mv-ascii'),
          note: el('span', 'mv-note'),
          under: group.bytes,
          room,
          texts: [],
          shown: '',
        };
        view.root.append(el('span', 'mv-label', id), view.value, view.ascii, view.note);
        view.root.tabIndex = -1;
        // Read out after the cell itself: the details are filled in on focus.
        view.root.setAttribute('aria-describedby', this.#inspect.id);
        const select = () => this.#select(id);
        view.root.addEventListener('mouseenter', select);
        view.root.addEventListener('click', select);
        view.root.addEventListener('focus', () => {
          this.#rove(id);
          select();
        });
        body.append(view.root);
        this.#cells.set(id, view);
      }
      if (group.title) section.append(el('p', 'mv-group-title', group.title));
      section.append(body);
      this.#stage.append(section);
      group.frames.forEach((frame, slot) => {
        const node = el('div', 'mv-frame');
        node.append(el('span', '', frame.title));
        this.#frames.push({ frame, node, offset: (slot - group.frames.length) * FRAME_SLOT + 8 });
        this.#stage.append(node);
      });
    }
    let others = 0;
    for (const name of new Set(d.states.flatMap((s) => [...s.pointers.keys()]))) {
      const chip = el('span', 'mv-ptr', `${name} →`);
      chip.dataset.hidden = '';
      chip.style.setProperty('--mv-p', POINTER_HUES[name.toLowerCase()] ?? OTHER_HUES[others++ % OTHER_HUES.length]);
      this.#chips.set(name, chip);
      this.#stage.append(chip);
    }
    const overlay = svg('svg', 'mv-arrows');
    overlay.setAttribute('aria-hidden', 'true');
    for (const from of new Set(d.states.flatMap((s) => [...s.arrows.keys()]))) {
      const view: ArrowView = { root: svg('g', 'mv-arrow'), line: svg('path', 'mv-arrow-line'), head: svg('path', 'mv-arrow-head'), shown: '' };
      // Lets the line be drawn in as one dash, whatever its real length.
      view.line.setAttribute('pathLength', '1');
      view.root.dataset.hidden = '';
      view.root.append(view.line, view.head);
      overlay.append(view.root);
      this.#arrows.set(from, view);
    }
    if (this.#arrows.size) this.#stage.append(overlay);

    const layout = el('div', 'mv-layout');
    if (code) {
      const holder = el('div', 'mv-code');
      holder.append(code);
      layout.append(holder);
      this.#linkCode(code);
    }
    layout.append(this.#stage);

    this.#caption = el('p', 'mv-caption');
    this.#caption.setAttribute('aria-live', 'polite');
    this.#caption.hidden = d.captions.every((caption) => !caption) && !d.input?.rules.length;

    const controls = el('div', 'mv-controls');
    this.#prev = button('mv-btn', '←', 'ขั้นก่อนหน้า', () => this.goTo(this.#step - 1));
    this.#next = button('mv-btn', '→', 'ขั้นถัดไป', () => this.goTo(this.#step + 1));
    this.#play = button('mv-btn mv-play', '', '', () => this.#toggle());
    const track = el('div', 'mv-track');
    this.#segments = d.states.map((_, i) => button('mv-seg', '', i === 0 ? 'เริ่มต้น' : `ขั้นที่ ${i}`, () => this.goTo(i)));
    track.append(...this.#segments);
    controls.append(this.#prev, track, this.#next, this.#play);
    controls.hidden = last === 0;

    // The cell details go last: their height varies, and nothing below them can be pushed around.
    this.replaceChildren(bar, layout, this.#caption, controls, ...(d.input ? [this.#buildEntry(d.input)] : []), this.#inspect);
    this.style.setProperty('--frame-slot', `${FRAME_SLOT}px`);

    this.addEventListener('keydown', (e) => this.#key(e));
  }

  /** ← → change the step. On a cell ↑ ↓ Home End go to another cell, and so do ← → in a diagram without steps. */
  #key(e: KeyboardEvent) {
    // Alt+← is the browser's Back.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const sideways = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (sideways && this.#diagram.states.length > 1) {
      e.preventDefault();
      this.goTo(this.#step + sideways);
      return;
    }
    // Anywhere else the keys keep their meaning: the caret in a playground's field, its slider, the page.
    if (!(e.target instanceof Element) || !e.target.closest('.mv-cell')) return;
    const shown = [...this.#cells.keys()].filter((id) => !this.#state.cells.get(id)!.hidden);
    const at = shown.indexOf(this.#roving);
    const along = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : sideways;
    const next = e.key === 'Home' ? shown[0] : e.key === 'End' ? shown.at(-1) : along ? shown[at + along] : undefined;
    if (e.key === 'Home' || e.key === 'End' || along) e.preventDefault();
    if (next) this.#cells.get(next)!.root.focus();
  }

  #rove(id: string) {
    this.#roving = id;
    for (const [other, view] of this.#cells) view.root.tabIndex = other === id ? 0 : -1;
  }

  /** A step may fold the Tab stop away: the nearest cell still on screen takes over, with the focus if it was there. */
  #keepRoving() {
    const ids = [...this.#cells.keys()];
    const shown = (id: string | undefined) => this.#state.cells.get(id ?? '')?.hidden === false;
    if (shown(this.#roving)) return;
    const at = Math.max(0, ids.indexOf(this.#roving));
    const near = ids.map((_, d) => [ids[at + d], ids[at - d]].find(shown)).find(Boolean) ?? '';
    const focused = this.#cells.get(this.#roving)?.root === document.activeElement;
    this.#rove(near);
    if (focused) this.#cells.get(near)?.root.focus();
  }

  /** Px a group keeps free for arrows: a lane per nested arc, or enough for a curve to another group to turn in. */
  #arrowRoom(group: Group) {
    const inside = (id: string) => group.cells.includes(id);
    const arcs = Math.max(0, ...this.#lanes.flatMap((lanes) => group.cells.map((id) => (lanes.get(id) ?? -1) + 1)));
    const leaves = this.#diagram.states.some((s) => [...s.arrows].some(([from, { to }]) => inside(from) !== inside(to)));
    const lanes = Math.max(arcs, leaves ? 3 : 0);
    return lanes && lanes * LANE + 10;
  }

  /** The playground's controls: what the input did, the field, and a slider that types `A`s. */
  #buildEntry(input: Input) {
    const capacity = input.cells.reduce((sum, cell) => sum + cell.bytes.length, 0);
    this.dataset.via = input.via;

    const stats = el('p', 'mv-stats');
    stats.append(el('span', ''), el('span', 'mv-cut'), el('span', 'mv-rest'));

    const field = el('input', 'mv-field');
    field.type = 'text';
    field.value = input.start;
    field.spellcheck = false;
    field.autocomplete = 'off';
    field.autocapitalize = 'off';
    field.addEventListener('input', () => this.#show(0, true));
    const name = el('span', '');
    name.append(...inline(input.label || 'ลองพิมพ์ input'));
    const labelled = el('label', 'mv-entry');
    labelled.append(name, field);

    const slider = el('input', 'mv-slider');
    slider.type = 'range';
    // A little past the last cell, so the reader also sees input fall off the end.
    slider.max = String(capacity + 8);
    slider.addEventListener('input', () => {
      field.value = 'A'.repeat(Number(slider.value));
      this.#show(0, true);
    });
    const slide = el('label', 'mv-slide');
    slide.append(el('span', '', 'เติม A'), slider);
    const clear = button('mv-btn', 'ล้าง', 'กลับไปค่าเริ่มต้น', () => {
      field.value = input.start;
      this.#show(0, true);
    });
    const row = el('div', 'mv-entry-row');
    row.append(slide, clear);

    this.#entry = { field, slider, stats };
    const panel = el('div', 'mv-input');
    panel.append(stats, labelled, row);
    return panel;
  }

  /** Lines of the linked code that some step is about become buttons to that step. */
  #linkCode(code: HTMLElement) {
    // `line:` means the number printed beside the line, so `startLineNumber=40` and the unnumbered
    // summary row of a `collapse={...}` section work as they read. Without line numbers, count from 1.
    const lines = [...code.querySelectorAll<HTMLElement>('.ec-line')];
    const numbered = lines.filter((node) => node.querySelector('.ln')?.textContent);
    if (numbered.length) for (const node of numbered) this.#codeLines.set(Number(node.querySelector('.ln')!.textContent), node);
    else lines.forEach((node, i) => this.#codeLines.set(i + 1, node));
    const stepsOf = new Map<number, number[]>();
    this.#diagram.states.forEach((state, step) => {
      for (const line of state.lines) stepsOf.set(line, [...(stepsOf.get(line) ?? []), step]);
    });
    for (const [line, steps] of stepsOf) {
      const node = this.#codeLines.get(line);
      if (!node) continue;
      node.classList.add('mv-line-link');
      node.title = 'กดเพื่อดู memory ตอนถึงบรรทัดนี้';
      // A line inside a `collapse={...}` section would light up unseen.
      const folded = node.closest('details');
      if (folded) folded.open = true;
      node.addEventListener('click', () => {
        // Dragging across a line to copy it ends in a click too.
        if (getSelection()?.toString()) return;
        // A line visited by several steps (a loop) moves on to its next visit on each click.
        this.goTo(steps.find((s) => s > this.#step) ?? steps[0]);
      });
    }
  }

  /**
   * Captions wrap and cells fold away, so steps differ in height. Each such part gets the height
   * of its tallest step: the buttons then stay under the cursor while the reader keeps clicking.
   */
  #reserve() {
    const d = this.#diagram;
    const parts = [this.#caption, ...(this.#entry ? [this.#entry.stats] : []), ...this.#stage.querySelectorAll<HTMLElement>('.mv-group')];
    for (const part of parts) part.style.minHeight = '';
    this.classList.add('mv-measuring');
    this.#width = this.#stage.clientWidth;
    this.#slot = Math.max(0, ...[...this.#chips.values()].map((c) => c.offsetWidth)) + 6;
    this.style.setProperty('--slot', `${this.#slot}px`);

    const tallest = parts.map(() => 0);
    const measure = () => parts.forEach((part, k) => (tallest[k] = Math.max(tallest[k], part.offsetHeight)));
    if (d.input) this.#reserveEntry(d.input, measure);
    else {
      d.states.forEach((state, i) => {
        for (const [id, view] of this.#cells) view.root.toggleAttribute('data-hidden', state.cells.get(id)!.hidden);
        this.#say(d.captions[i]);
        measure();
      });
    }
    parts.forEach((part, k) => (part.style.minHeight = `${tallest[k]}px`));

    this.#show(this.#step, false);
    // Flush the styles before transitions come back, or the last measured state would animate away.
    void this.offsetHeight;
    this.classList.remove('mv-measuring');
  }

  /**
   * A playground changes while the reader types, and the field must stay under their fingers.
   * A cell is widest either as it was written or as bytes, so it keeps the wider of the two;
   * the numbers and the caption get the height of their longest text.
   */
  #reserveEntry(input: Input, measure: () => void) {
    const views = input.cells.map((cell) => this.#cells.get(cell.label)!);
    for (const { value, ascii } of views) value.style.minWidth = ascii.style.minWidth = '';
    const [stop] = STOPS[input.via];
    const most = 'A'.repeat(Number(this.#entry!.slider.max)) + (stop === undefined ? '' : `${inputText(Uint8Array.of(stop))}A`);
    const [bare, full] = ['', most].map((text) => {
      this.#paint(this.#pour(text), undefined);
      return views.map(({ value, ascii }) => [value.offsetWidth, ascii.offsetWidth]);
    });
    views.forEach(({ value, ascii }, k) => {
      value.style.minWidth = `${Math.max(bare[k][0], full[k][0])}px`;
      ascii.style.minWidth = `${Math.max(bare[k][1], full[k][1])}px`;
    });
    // The numbers now show their longest text; the caption goes through every message it can hold.
    this.#say(this.#diagram.captions[0]);
    measure();
    for (const rule of input.rules) {
      this.#say(rule.message, rule.color);
      measure();
    }
  }

  /** While cells unfold or fold away their neighbours move; keep chips and brackets on them until it settles. */
  #follow() {
    cancelAnimationFrame(this.#following);
    const until = performance.now() + 450;
    const tick = () => {
      this.#place(true);
      if (performance.now() < until) this.#following = requestAnimationFrame(tick);
    };
    this.#following = requestAnimationFrame(tick);
  }

  #select(id: string) {
    this.#selected = id;
    this.#describe();
  }

  /** The line under the diagram: details of the chosen cell, the way a debugger would print them. */
  #describe() {
    for (const [id, view] of this.#cells) view.root.toggleAttribute('data-selected', id === this.#selected);
    const cell = this.#state.cells.get(this.#selected);
    if (!cell || cell.hidden) {
      this.#inspect.replaceChildren(el('span', 'mv-hint', 'ชี้หรือแตะที่ช่องเพื่อดูรายละเอียด'));
      return;
    }
    const before = this.#before?.cells.get(this.#selected);
    const facts = decode(cell);
    if (before && !before.hidden && valueOf(before) !== valueOf(cell)) facts.push(`${this.#live ? 'ค่าเดิม' : 'ก่อนขั้นนี้'}: ${valueOf(before)}`);
    const arrow = this.#state.arrows.get(this.#selected);
    if (arrow) facts.push(`ชี้ไปที่ ${arrow.to}`);
    this.#inspect.replaceChildren(el('b', '', this.#selected), ...facts.map((fact) => el('span', '', fact)));
  }

  #toggle() {
    if (this.#timer) return this.#stop();
    const last = this.#diagram.states.length - 1;
    // Pressing play at the end runs the whole thing again from the start.
    this.#show(this.#step === last ? 0 : this.#step + 1, true);
    this.#timer = window.setInterval(() => {
      if (this.#step === last) this.#stop();
      else this.#show(this.#step + 1, true);
    }, STEP_MS);
    this.#syncControls();
  }

  #stop() {
    clearInterval(this.#timer);
    this.#timer = 0;
    this.#syncControls();
  }

  #syncControls() {
    const d = this.#diagram;
    const last = d.states.length - 1;
    this.#prev.disabled = this.#step === 0;
    this.#next.disabled = this.#step === last;
    this.#play.textContent = this.#timer ? '⏸ หยุด' : this.#step === last ? '↺ เล่นใหม่' : '▶ เล่น';
    this.#segments.forEach((segment, i) => {
      // An empty aria-current, which toggleAttribute would write, means "not current".
      if (i === this.#step) segment.setAttribute('aria-current', 'step');
      else segment.removeAttribute('aria-current');
      segment.toggleAttribute('data-done', i < this.#step);
    });
    this.#count.textContent = d.input ? `${d.input.via}()` : last ? `${this.#step} / ${last}` : '';
  }

  #say(text: string, color = '') {
    if (text !== this.#said) this.#caption.replaceChildren(...inline(text));
    this.#said = text;
    this.#caption.dataset.color = color;
  }

  /** The playground's state for a line of input; also fills in the numbers under the diagram. */
  #pour(text: string): State {
    const input = this.#diagram.input!;
    const base = this.#diagram.states[0];
    const { slider, stats } = this.#entry!;
    const result = pour(text, input.via, input.cells, input.rules);
    const cells = new Map(base.cells);
    let offset = 0;
    for (const { label, bytes, written } of result.cells) {
      const start = offset;
      offset += bytes.length;
      // An untouched cell stays as the author wrote it; one the input reached shows its bytes.
      if (!written) continue;
      const tokens = bytes.map((byte, i) => ({
        text: hex(byte),
        color: i >= written ? '' : start + i < input.size ? 'gold' : 'red',
        nul: start + i === result.nul,
      }));
      cells.set(label, { ...base.cells.get(label)!, tokens });
    }

    const [wrote, cut, rest] = stats.children as HTMLCollectionOf<HTMLElement>;
    wrote.textContent = `เขียน ${result.written.length} byte${result.nul === -1 ? '' : ' รวม \\0 ปิดท้าย'}`;
    cut.hidden = result.cut.length === 0;
    if (!cut.hidden) {
      // What comes after the stop is not lost with scanf and gets: the next read gets it.
      const stop = `0x${hex(result.cut[0])}`;
      const left = result.left.length;
      if (input.via === 'scanf') cut.textContent = `scanf หยุดที่ ${stop} เหลือค้างใน stdin ${left} byte รวม ${stop} ด้วย`;
      else if (input.via === 'gets') cut.textContent = `gets หยุดที่ ${stop} แล้วทิ้งไป เหลือค้างใน stdin ${left} byte`;
      else if (input.via === 'fgets') cut.textContent = `fgets เก็บ 0x0a แล้วหยุด เหลือค้างใน stdin ${left} byte`;
      else cut.textContent = `strcpy หยุดที่ ${stop} อีก ${left} byte ไม่ถูกคัดลอก`;
    }
    rest.hidden = result.rest.length === 0;
    rest.textContent = `ล้นช่องสุดท้าย ${result.rest.length} byte`;
    slider.value = String(result.nul === -1 ? result.written.length : result.nul);
    this.#verdict = result.rule;
    return { ...base, cells };
  }

  /** Put a state's values into the cells. Returns the tokens whose text changed, in reading order. */
  #paint(state: State, before: State | undefined) {
    const changed: HTMLElement[] = [];
    for (const [id, view] of this.#cells) {
      const cell = state.cells.get(id)!;
      const shown = cell.tokens.map((t) => `${t.text}#${t.color}${t.nul ? '!' : ''}`).join(' ');
      if (shown !== view.shown) {
        view.value.replaceChildren(
          ...cell.tokens.map((token, i) => {
            const box = el('span', 'mv-tok');
            box.dataset.color = token.color;
            box.toggleAttribute('data-nul', token.nul === true);
            box.append(el('span', 'mv-t', token.text));
            if (token.text !== view.texts[i]) changed.push(box);
            return box;
          }),
        );
        view.texts = cell.tokens.map((t) => t.text);
        view.shown = shown;
      }
      view.ascii.textContent = ascii(view.texts);
      view.note.textContent = cell.note;
      view.root.dataset.color = cell.color;
      view.root.toggleAttribute('data-hidden', cell.hidden);
      const old = before?.cells.get(id);
      view.root.toggleAttribute('data-changed', Boolean(old) && !cell.hidden && (old!.hidden || valueOf(old!) !== valueOf(cell)));
    }
    return changed;
  }

  #show(step: number, animate: boolean) {
    const d = this.#diagram;
    this.#step = step;
    if (this.#entry) this.#live = this.#pour(this.#entry.field.value);
    const state = this.#state;
    const folding = [...this.#cells].some(([id, view]) => view.root.hasAttribute('data-hidden') !== state.cells.get(id)!.hidden);

    // Tokens whose text changed appear one after another, in reading order: that is what makes
    // an overflow look like it pours from one cell into the next. In a playground the bytes the
    // input did not reach change only their form (0x… into bytes); those stay still.
    const changed = this.#paint(state, this.#before).filter((box) => !d.input || box.dataset.color);
    if (animate) {
      const gap = Math.min(90, 900 / changed.length);
      changed.forEach((box, i) => {
        box.style.setProperty('--mv-delay', `${Math.round(i * gap)}ms`);
        box.classList.add('mv-changed');
      });
    }

    for (const [number, line] of this.#codeLines) line.classList.toggle('mv-line-on', state.lines.includes(number));
    const rule = d.input?.rules[this.#verdict];
    this.#say(rule?.message ?? d.captions[step], rule?.color);
    this.#syncControls();
    this.#keepRoving();
    this.#describe();
    this.#place(animate);
    if (animate && folding) this.#follow();
    if (window.parent !== window) sessionStorage.setItem(this.#memoryKey, String(step));
  }

  /** Marks the sides where cells are scrolled out of sight; the styles fade that edge, so a phone shows there is more. */
  #cue() {
    const { scrollLeft, scrollWidth, clientWidth } = this.#stage;
    this.#stage.toggleAttribute('data-more-start', scrollLeft > 1);
    this.#stage.toggleAttribute('data-more-end', scrollLeft + clientWidth < scrollWidth - 1);
  }

  /** Put pointer chips beside (rows) or under (bytes) their cell, frames beside their rows, and arrows between their cells. */
  #place(animate: boolean) {
    this.#cue();
    const state = this.#state;
    const stage = this.#stage.getBoundingClientRect();
    // Where the stage's own coordinates start, as the viewport sees it.
    const left = stage.left - this.#stage.scrollLeft;
    const top = stage.top - this.#stage.scrollTop;
    const toStage = (x: number, y: number) => `translate(${Math.round(x - left)}px, ${Math.round(y - top)}px)`;

    const taken = new Map<string, number>();
    for (const [name, chip] of this.#chips) {
      const target = state.pointers.get(name);
      const view = target && !state.cells.get(target)!.hidden ? this.#cells.get(target) : undefined;
      chip.toggleAttribute('data-hidden', !view);
      if (!view || !target) continue;
      const slot = taken.get(target) ?? 0;
      taken.set(target, slot + 1);
      chip.textContent = view.under ? `↑ ${name}` : `${name} →`;
      const anchor = view.root.getBoundingClientRect();
      // On a narrow screen a row's note sits under its value; the chip stays level with the value.
      const level = view.value.getBoundingClientRect();
      const x = view.under ? anchor.left : anchor.left - slot * this.#slot - chip.offsetWidth - 6;
      // Under byte boxes the arrows come first, then the chips.
      const y = view.under ? anchor.bottom + view.room + 4 + slot * (chip.offsetHeight + 3) : level.top + (level.height - chip.offsetHeight) / 2;
      chip.style.transition = animate ? '' : 'none';
      chip.style.transform = toStage(x, y);
    }

    for (const { frame, node, offset } of this.#frames) {
      const from = this.#cells.get(frame.from)!.root;
      const a = from.getBoundingClientRect();
      const b = this.#cells.get(frame.to)!.root.getBoundingClientRect();
      const frameTop = Math.min(a.top, b.top);
      node.style.height = `${Math.round(Math.max(a.bottom, b.bottom) - frameTop)}px`;
      node.style.transform = toStage(from.parentElement!.getBoundingClientRect().right + offset, frameTop);
    }

    /**
     * Where an arrow meets a cell: under a byte box, or at the side of a row that faces the other
     * cell (the right side when they are stacked). `shift` keeps the arrow that leaves a cell and
     * the one that arrives from touching it at the same spot.
     */
    const anchor = (id: string, box: DOMRect, other: DOMRect, shift: number): Anchor => {
      const view = this.#cells.get(id)!;
      const boxes = view.value.getBoundingClientRect();
      if (view.under) return { x: boxes.left + boxes.width / 2 + shift - left, y: box.bottom + 3 - top, nx: 0, ny: 1 };
      // Level with the value, not with the note that may sit under it.
      const y = boxes.top + boxes.height / 2 + shift - top;
      // Pointer chips sit left of the row; an arrow from that side stops before them.
      if (other.right <= box.left) return { x: box.left - (taken.get(id) ?? 0) * this.#slot - 3 - left, y, nx: -1, ny: 0 };
      return { x: box.right + 3 - left, y, nx: 1, ny: 0 };
    };
    const lanes = this.#lanes[this.#step];
    const arrived = new Map<string, number>();
    for (const [from, view] of this.#arrows) {
      const arrow = state.arrows.get(from);
      // An arrow needs both of its ends on screen.
      if (!arrow || state.cells.get(from)!.hidden || state.cells.get(arrow.to)!.hidden) {
        view.root.dataset.hidden = '';
        view.shown = '';
        continue;
      }
      const a = this.#cells.get(from)!.root.getBoundingClientRect();
      const b = this.#cells.get(arrow.to)!.root.getBoundingClientRect();
      // An arrow from a cell to itself needs its two ends further apart to read as a loop.
      const shift = from === arrow.to ? 7 : 4;
      // Several arrows into one cell arrive a little apart, so every head shows.
      const nth = arrived.get(arrow.to) ?? 0;
      arrived.set(arrow.to, nth + 1);
      const start = anchor(from, a, b, -shift);
      const tip = anchor(arrow.to, b, a, shift + nth * 6);
      const lane = lanes.get(from);
      view.line.setAttribute('d', lane === undefined ? curve(start, tip) : arc(start, tip, lane));
      view.head.setAttribute('d', headAt(tip));
      view.root.dataset.color = arrow.color;
      delete view.root.dataset.hidden;
      const shown = `${arrow.to}#${arrow.color}`;
      if (animate && shown !== view.shown) draw(view);
      view.shown = shown;
    }
  }
}

/** `#bof:2` -> the diagram named `bof` on this page and the step 2: the address of one step of a named diagram. */
function linkedStep(hash: string) {
  const m = /^#([a-z][\w-]*):(\d+)$/i.exec(hash);
  const target = m && document.querySelector<PwnMemory>(`pwn-memory[data-id="${m[1]}"]`);
  return target ? { target, step: Number(m![2]) } : undefined;
}

/** The page was opened at the address of a step, by a link on another page or a bookmark: show it. */
function arrive(scroll: boolean) {
  const linked = linkedStep(location.hash);
  if (!linked) return;
  linked.target.goTo(linked.step);
  // No element has such an id, so the browser scrolled nowhere on its own.
  if (scroll) linked.target.scrollIntoView({ behavior: 'instant', block: 'center' });
}

if (!customElements.get('pwn-memory')) {
  customElements.define('pwn-memory', PwnMemory);
  arrive(true);
  // Going back or forward restores the scroll position the reader left; only a new visit jumps to the diagram.
  let returning = false;
  document.addEventListener('astro:before-swap', (e) => {
    returning = e.navigationType === 'traverse';
  });
  document.addEventListener('astro:after-swap', () => arrive(!returning));
  // [ดูตอนทับ ret](#bof:3) in the text plays that step. Capture phase, so the page router does not treat it as a jump.
  document.addEventListener(
    'click',
    (e) => {
      const link = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
      const linked = linkedStep(link?.getAttribute('href') ?? '');
      if (!linked) return;
      e.preventDefault();
      linked.target.goTo(linked.step);
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      linked.target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
    },
    true,
  );
}

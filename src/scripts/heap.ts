/**
 * <pwn-heap>: what a reader can do with a ```heap block (drawn by src/lib/blocks/heap.ts).
 *
 * The page holds the first picture and the inspector of the cell it opens on. `data-source` holds
 * the block's text; this element reads it again and draws, with the functions the build used, the
 * strips of the other steps and the inspector of whatever cell the reader points at. Every step's
 * strip, caption and own panel lie on top of one another, and `data-on` marks the ones that show.
 * Unfolding a run of plain rows, and the raw view, draw the strips anew.
 *
 * The inspector shows the cell the reader pinned (a click, a tap, Enter), else the one under the
 * pointer or with the focus, else the cell the step opens on. Whatever it shows is marked in the
 * strip, with what it leads to: the segment of its chunk, the row a size or a pointer names, and an
 * arrow to that row beside the strip.
 *
 * With the keyboard: Tab lands on one cell, ↑ and ↓ move through the cells, the names of the chunks
 * and the folded runs, Enter pins a cell (or unfolds a run) and Esc lets it go, ← and → change the
 * step from anywhere inside.
 *
 * Steps, the linked code block and `#id:step` links work as they do in <pwn-memory>
 * (src/scripts/memory-viz.ts), whose step bar this block wears.
 *
 * A custom element, because it has to draw the other steps and take over the code block above it
 * the moment its HTML is there: on a first load, and each time the editor's preview replaces the article.
 */
import { BlockError } from '../lib/blocks/shared.ts';
import type { Hast } from '../lib/blocks/shared.ts';
import { draw, inspect, linksOf, parse, summary } from '../lib/blocks/heap.ts';
import type { Heap, Links } from '../lib/blocks/heap.ts';

const STEP_MS = 1800;
/** Length of an arrowhead, in px. */
const HEAD = 8;
/** What the arrow keys stop at in a strip. */
const STOPS = '.hp-cell, .hp-name, .hp-band';

/** A node of the build as a node of the page: the same names an HTML page would have for its properties. */
function dom(node: Hast): Node {
  if (node.type === 'text') return document.createTextNode(node.value ?? '');
  const element = document.createElement(node.tagName!);
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    if (value === false || value === undefined || value === null) continue;
    const name = key === 'className' ? 'class' : /^(?:data|aria)[A-Z]/.test(key) ? key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`) : key.toLowerCase();
    element.setAttribute(name, value === true ? '' : Array.isArray(value) ? value.join(' ') : String(value));
  }
  element.append(...(node.children ?? []).map(dom));
  return element;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS('http://www.w3.org/2000/svg', tag);
}

/** What the inspector is about: a cell by its address, or a chunk by its name. */
type Subject = { at: string } | { chunk: string };

class PwnHeap extends HTMLElement {
  #heap?: Heap;
  #step = 0;
  #timer = 0;
  /** The cell the reader pinned, and what the pointer or the focus is on. */
  #pinned?: string;
  #hover?: Subject;
  /** The plain rows the reader unfolded, by address, in every step alike. */
  #open = new Set<bigint>();
  #raw = false;
  /** What the inspector shows now, to leave it alone while nothing changes. */
  #shown = '';
  /** While a step moves the focus to its own table: that is not the reader pointing at a cell. */
  #moving = false;
  /** Lines of the linked code block, by the number a `line:` refers to. */
  #codeLines = new Map<number, HTMLElement>();
  #live!: HTMLElement;
  #arrows!: SVGSVGElement;
  #resize = new ResizeObserver(() => this.#point());

  connectedCallback() {
    if (this.#heap) {
      // Already built and only moved in the document.
      this.#resize.observe(this.#steps);
      return;
    }
    try {
      this.#heap = parse(this.dataset.source ?? '');
    } catch (error) {
      // The build read the same text; a block it could not read is a red box, not this element.
      if (error instanceof BlockError) return;
      throw error;
    }
    this.#build();
    // A step named in the address is `arrive`'s to open: during a page navigation the address is still the old one here.
    this.#show(Math.min(this.#remembered(), this.#heap.pictures.length - 1));
    this.#resize.observe(this.#steps);
  }

  disconnectedCallback() {
    clearInterval(this.#timer);
    this.#resize.disconnect();
  }

  /** Jump to a step from outside: a link in the text, or a line of the linked code. */
  goTo(step: number) {
    if (!this.#heap) return;
    this.#stop();
    this.#show(Math.max(0, Math.min(step, this.#heap.pictures.length - 1)));
  }

  get #card() {
    return this.querySelector<HTMLElement>('.blk-heap')!;
  }
  get #steps() {
    return this.querySelector<HTMLElement>('.hp-steps')!;
  }
  /** The strip that shows. */
  get #table() {
    return this.querySelector<HTMLElement>('.hp-step[data-on]')!;
  }

  // The editor's preview re-creates the block on every keystroke and reloads after each save;
  // there, and only there, it reopens on the step being worked on instead of rewinding.
  get #memoryKey() {
    return `pwn-heap:${location.pathname}:${[...document.querySelectorAll('pwn-heap')].indexOf(this)}`;
  }
  #remembered() {
    return window.parent === window ? 0 : Number(sessionStorage.getItem(this.#memoryKey)) || 0;
  }

  #build() {
    const heap = this.#heap!;
    const inspector = this.querySelector('.hp-inspector')!;
    heap.pictures.forEach((picture, nth) => {
      if (!nth) return;
      this.#steps.append(dom(draw(heap, nth)));
      const panel = Object.assign(document.createElement('div'), { className: 'hp-panel' });
      panel.dataset.step = String(nth);
      panel.append(dom(inspect(heap, nth, picture.focus)));
      inspector.append(panel);
    });
    // The panel of whatever cell the reader chooses: it lies with the steps' own, and takes their place while it shows.
    this.#live = Object.assign(document.createElement('div'), { className: 'hp-panel hp-live' });
    inspector.append(this.#live);
    this.#arrows = svg('svg');
    this.#arrows.setAttribute('class', 'hp-arrows');
    this.#arrows.setAttribute('aria-hidden', 'true');
    this.#arrows.append(svg('path'), svg('path'), svg('circle'));
    this.#steps.append(this.#arrows);
    this.#linkCode();

    this.addEventListener('click', (event) => this.#click(event));
    this.addEventListener('keydown', (event) => this.#key(event));
    // A finger has no hover: its tap pins the cell.
    this.addEventListener('pointerover', (event) => event.pointerType === 'mouse' && this.#over(event.target));
    this.#steps.addEventListener('pointerleave', () => this.#over(null));
    this.addEventListener('focusin', (event) => this.#over(event.target));
    this.addEventListener('focusout', () => this.#over(null));
  }

  /** The Expressive Code block right above moves into the card, and the lines some step is about become buttons to that step. */
  #linkCode() {
    const heap = this.#heap!;
    if (!heap.code) return;
    const code = this.previousElementSibling;
    if (!code?.classList.contains('expressive-code')) {
      const box = Object.assign(document.createElement('div'), { className: 'blk-error' });
      box.setAttribute('role', 'alert');
      const reason = document.createElement('p');
      reason.append(Object.assign(document.createElement('b'), { textContent: 'heap' }), ` บรรทัด ${heap.code}: code: above ต้องมี code block อยู่ติดด้านบนของ heap block นี้`);
      box.append(reason);
      this.#card.querySelector('.blk-bar')!.after(box);
      return;
    }
    // The classes of ```memory's linked code, and so its look (src/styles/blocks/memory.css).
    const holder = Object.assign(document.createElement('div'), { className: 'hp-code mv-code blk-code' });
    holder.append(code);
    this.#card.querySelector('.blk-bar')!.after(holder);

    // `line:` means the number printed beside the line, so `startLineNumber=40` and the unnumbered
    // summary row of a `collapse={...}` section work as they read. Without line numbers, count from 1.
    const lines = [...code.querySelectorAll<HTMLElement>('.ec-line')];
    const numbered = lines.filter((node) => node.querySelector('.ln')?.textContent);
    if (numbered.length) for (const node of numbered) this.#codeLines.set(Number(node.querySelector('.ln')!.textContent), node);
    else lines.forEach((node, nth) => this.#codeLines.set(nth + 1, node));
    const stepsOf = new Map<number, number[]>();
    heap.pictures.forEach((picture, step) => {
      for (const line of picture.lines) stepsOf.set(line, [...(stepsOf.get(line) ?? []), step]);
    });
    for (const [line, steps] of stepsOf) {
      const node = this.#codeLines.get(line);
      if (!node) continue;
      node.classList.add('mv-line-link');
      node.title = 'กดเพื่อดู heap ตอนถึงบรรทัดนี้';
      // A line inside a `collapse={...}` section would light up unseen.
      const folded = node.closest('details');
      if (folded) folded.open = true;
      node.addEventListener('click', () => {
        // Dragging across a line to copy it ends in a click too.
        if (getSelection()?.toString()) return;
        // A line visited by several steps (a loop) moves on to its next visit on each click.
        this.goTo(steps.find((step) => step > this.#step) ?? steps[0]);
      });
    }
  }

  #show(step: number) {
    const heap = this.#heap!;
    const card = this.#card;
    const last = heap.pictures.length - 1;
    // A cell of the step that goes away, or a button about to be disabled, would take the focus, and the arrow keys, with it.
    const held = this.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    this.#step = step;
    this.#pinned = undefined;
    this.#hover = undefined;
    if (last > 0) card.dataset.step = String(step);
    for (const part of this.querySelectorAll<HTMLElement>('.hp-step, .hp-caption, .hp-panel[data-step]')) part.toggleAttribute('data-on', Number(part.dataset.step) === step);
    for (const [number, line] of this.#codeLines) line.classList.toggle('mv-line-on', heap.pictures[step].lines.includes(number));
    const count = this.querySelector('.hp-count');
    if (count) count.textContent = `${step} / ${last}`;
    this.#syncControls(held);
    if (held?.closest('.hp-step:not([data-on])')) this.#refocus(held);
    this.#hover = undefined;
    this.#sync();
    if (window.parent !== window) sessionStorage.setItem(this.#memoryKey, String(step));
  }

  /** Moves the focus to what `held`, now hidden or gone, is in the strip that shows. */
  #refocus(held: HTMLElement) {
    const chunk = held.closest<HTMLElement>('.hp-strip')?.dataset.chunk;
    const { at, from } = held.dataset;
    const same = at ? `.hp-cell[data-at="${at}"]` : from ? `.hp-band[data-from="${from}"]` : chunk ? `.hp-strip[data-chunk="${CSS.escape(chunk)}"] > .hp-name` : '';
    this.#moving = true;
    ((same && this.#table.querySelector<HTMLElement>(same)) || this.#card).focus({ preventScroll: true });
    this.#moving = false;
  }

  /** Every step's strip drawn anew, after the reader unfolded a run or switched the view. */
  #redraw() {
    const held = document.activeElement instanceof HTMLElement && this.#table.contains(document.activeElement) ? document.activeElement : null;
    const keep = this.#pinned === undefined ? undefined : BigInt(this.#pinned);
    for (const old of this.#steps.querySelectorAll<HTMLElement>('.hp-step')) {
      const step = Number(old.dataset.step);
      const strip = dom(draw(this.#heap!, step, { raw: this.#raw, open: this.#open, keep })) as HTMLElement;
      strip.toggleAttribute('data-on', step === this.#step);
      old.replaceWith(strip);
    }
    if (held) this.#refocus(held);
    // The cell pointed at may be folded away now.
    this.#hover = undefined;
    this.#shown = '';
    this.#sync();
  }

  #syncControls(held: HTMLElement | null = null) {
    const last = this.#heap!.pictures.length - 1;
    for (const button of this.querySelectorAll<HTMLButtonElement>('[data-hp-go]')) {
      const go = button.dataset.hpGo;
      if (go === 'play') button.textContent = this.#timer ? '⏸ หยุด' : this.#step === last ? '↺ เล่นใหม่' : '▶ เล่น';
      else if (go === 'prev' || go === 'next') {
        const off = go === 'prev' ? this.#step === 0 : this.#step === last;
        if (off && button === held) this.#card.focus({ preventScroll: true });
        button.disabled = off;
      } else {
        // An empty aria-current, which toggleAttribute would write, means "not current".
        if (Number(go) === this.#step) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
        button.toggleAttribute('data-done', Number(go) < this.#step);
      }
    }
  }

  #toggle() {
    if (this.#timer) return this.#stop();
    const last = this.#heap!.pictures.length - 1;
    // Pressing play at the end runs the whole thing again from the start.
    this.#show(this.#step === last ? 0 : this.#step + 1);
    this.#timer = window.setInterval(() => {
      if (this.#step === last) this.#stop();
      else this.#show(this.#step + 1);
    }, STEP_MS);
    this.#syncControls();
  }

  #stop() {
    clearInterval(this.#timer);
    this.#timer = 0;
    this.#syncControls();
  }

  /** What the pointer, or the focus, is on: a cell, the name of a chunk, or neither. */
  #over(target: EventTarget | null) {
    if (this.#moving) return;
    const on = target instanceof Element ? target.closest<HTMLElement>('.hp-step[data-on] :is(.hp-cell, .hp-strip)') : null;
    // Between two cells, and on a note, the last cell stays: nothing flickers while the pointer crosses a line.
    if (target && !on) return;
    this.#hover = on?.dataset.at ? { at: on.dataset.at } : on?.dataset.chunk ? { chunk: on.dataset.chunk } : undefined;
    this.#sync();
  }

  /** The inspector, the marks in the strip and the arrow, for the cell the reader pinned, else the one pointed at, else the one the step opens on. */
  #sync() {
    const heap = this.#heap!;
    const table = this.#table;
    const focus = heap.pictures[this.#step].focus;
    const chosen: Subject | undefined = this.#pinned ? { at: this.#pinned } : this.#hover;
    const subject: Subject | undefined = chosen ?? (focus === undefined ? undefined : { at: `0x${focus.toString(16)}` });
    const key = `${this.#step}:${chosen ? 'live' : 'own'}:${JSON.stringify(subject)}:${this.#pinned ?? ''}`;
    if (key === this.#shown) return;
    this.#shown = key;

    // The step's own panel is in the page already; any other cell is drawn when it is asked for.
    if (chosen) this.#live.replaceChildren(dom('at' in chosen ? inspect(heap, this.#step, BigInt(chosen.at)) : summary(heap, this.#step, chosen.chunk)));
    this.#live.toggleAttribute('data-on', Boolean(chosen));
    this.querySelector(`.hp-panel[data-step="${this.#step}"]`)?.toggleAttribute('data-on', !chosen);

    for (const marked of this.querySelectorAll('[data-shown], [data-selected], [data-here], [data-lit], [data-mark]')) {
      for (const name of ['data-shown', 'data-selected', 'data-here', 'data-lit', 'data-mark']) marked.removeAttribute(name);
    }
    if (subject && 'at' in subject) {
      const cell = table.querySelector(`.hp-cell[data-at="${subject.at}"]`);
      cell?.setAttribute('data-shown', '');
      cell?.toggleAttribute('data-selected', subject.at === this.#pinned);
      cell?.closest('.hp-row')?.setAttribute('data-here', '');
    }
    // The raw view knows no chunks, so nothing leads anywhere in it.
    const links: Links = this.#raw || !subject ? { rows: [], strips: [] } : 'at' in subject ? linksOf(heap, this.#step, BigInt(subject.at)) : { lit: subject.chunk, rows: [], strips: [] };
    const lit = heap.pictures[this.#step].parts.find((part) => part.chunk.name === links.lit);
    if (lit) {
      table.querySelector(`.hp-seg[data-chunk="${CSS.escape(lit.chunk.name)}"]`)?.setAttribute('data-lit', '');
      if (lit.tail !== undefined) table.querySelector(`.hp-cell[data-lent][data-at="0x${lit.tail.toString(16)}"]`)?.setAttribute('data-lit', '');
    }
    for (const row of links.rows) this.#rowAt(row)?.setAttribute('data-mark', '');
    for (const name of links.strips) table.querySelector(`.hp-strip[data-chunk="${CSS.escape(name)}"]`)?.setAttribute('data-mark', '');
    this.#steps.dataset.arrow = subject && 'at' in subject && links.arrow !== undefined ? `${subject.at}:0x${links.arrow.toString(16)}` : '';
    this.#point();
  }

  /** The two cells of a row of the strip that shows, or the band the row is folded into. */
  #rowAt(at: bigint) {
    return (
      this.#table.querySelector(`.hp-row[data-at="0x${at.toString(16)}"] > .hp-pair`) ??
      [...this.#table.querySelectorAll<HTMLElement>('.hp-band')].find((band) => BigInt(band.dataset.from!) <= at && at <= BigInt(band.dataset.to!))
    );
  }

  /** The arrow beside the strip: a curve out of the row of the cell, past the edge of the strip, into the row it leads to. Drawn again when the rows move. */
  #point() {
    const [line, head, dot] = this.#arrows.children;
    const [from, to] = (this.#steps.dataset.arrow ?? '').split(':');
    const table = this.#table;
    const start = from && table.querySelector(`.hp-cell[data-at="${from}"]`)?.closest('.hp-pair');
    const end = to && this.#rowAt(BigInt(to));
    this.#arrows.toggleAttribute('data-off', !start || !end);
    if (!start || !end) return;
    const box = this.#steps.getBoundingClientRect();
    const [out, into] = [start.getBoundingClientRect(), end.getBoundingClientRect()];
    const [x, a] = [out.left - box.left, out.top + out.height / 2 - box.top];
    const [tip, b] = [into.left - box.left, into.top + into.height / 2 - box.top];
    // The addresses end where the first column of the strip's grid does: the curve, whose middle lies three quarters of the way to its two handles, stays right of them.
    const addresses = table.getBoundingClientRect().left - box.left + parseFloat(getComputedStyle(table).gridTemplateColumns);
    const handle = x - Math.min((x - addresses - 2) / 0.75, 12 + Math.abs(b - a) / 2);
    line.setAttribute('d', `M${x} ${a}C${handle} ${a} ${handle} ${b} ${tip - HEAD + 1} ${b}`);
    head.setAttribute('d', `M${tip} ${b}l${-HEAD} ${-HEAD / 2}v${HEAD}z`);
    dot.setAttribute('cx', String(x));
    dot.setAttribute('cy', String(a));
    dot.setAttribute('r', '3.5');
  }

  #click(event: MouseEvent) {
    const target = event.target as Element;
    const view = target.closest<HTMLElement>('[data-hp-view]')?.dataset.hpView;
    if (view) {
      this.#card.dataset.view = view;
      for (const button of this.querySelectorAll<HTMLElement>('[data-hp-view]')) button.setAttribute('aria-pressed', String(button.dataset.hpView === view));
      this.#raw = view === 'raw';
      return this.#redraw();
    }
    const band = target.closest<HTMLElement>('.hp-band');
    if (band) {
      // The rows it stands for: folded away they are all to be opened, open they are all to be folded.
      const open = band.getAttribute('aria-expanded') === 'true';
      for (let at = BigInt(band.dataset.from!); at <= BigInt(band.dataset.to!); at += 0x10n) {
        if (open) this.#open.delete(at);
        else this.#open.add(at);
      }
      return this.#redraw();
    }
    const go = target.closest<HTMLElement>('[data-hp-go]')?.dataset.hpGo;
    if (go === 'play') return this.#toggle();
    if (go) return this.goTo(go === 'prev' ? this.#step - 1 : go === 'next' ? this.#step + 1 : Number(go));
    // Not while the reader is selecting a value to copy.
    const cell = getSelection()?.toString() ? null : target.closest<HTMLElement>('.hp-step[data-on] .hp-cell');
    if (cell) this.#pin(cell);
  }

  /** Pins a cell in the inspector; the same cell again, or none, lets it go. */
  #pin(cell: HTMLElement | null) {
    this.#pinned = cell && cell.dataset.at !== this.#pinned ? cell.dataset.at : undefined;
    // Let go, the inspector goes back to the cell the step opens on, though the pointer or the focus is still here.
    if (!this.#pinned) this.#hover = undefined;
    this.#sync();
  }

  /** ← → change the step, ↑ ↓ Home End go to another cell or chunk, Enter pins the cell and Esc lets it go. */
  #key(event: KeyboardEvent) {
    // Alt+← is the browser's Back.
    if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLElement)) return;
    const { key, target } = event;
    const sideways = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    // A table wider than its card is scrolled with the same keys, once it has the focus itself.
    const scrolls = target.matches('.hp-scroll') && target.scrollWidth > target.clientWidth;
    if (sideways && this.#heap!.pictures.length > 1 && !scrolls) {
      event.preventDefault();
      this.goTo(this.#step + sideways);
      return;
    }
    if (key === 'Escape' && this.#pinned) return this.#pin(null);
    const at = target.closest<HTMLElement>(STOPS);
    if (!at || !this.#table.contains(at)) return;
    if ((key === 'Enter' || key === ' ') && at.matches('.hp-cell')) {
      event.preventDefault();
      return this.#pin(at);
    }
    // As they lie on the screen: the names of the chunks come before all rows in the markup.
    const stops = [...this.#table.querySelectorAll<HTMLElement>(STOPS)].map((stop) => ({ stop, top: stop.getBoundingClientRect().top })).sort((a, b) => a.top - b.top).map(({ stop }) => stop);
    const along = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
    const next = key === 'Home' ? stops[0] : key === 'End' ? stops.at(-1) : along ? stops[stops.indexOf(at) + along] : undefined;
    if (key === 'Home' || key === 'End' || along) event.preventDefault();
    if (!next) return;
    // One Tab stop for the strip: the cell the keys are on.
    for (const stop of stops) stop.tabIndex = stop === next ? 0 : -1;
    next.focus();
  }
}

/** `#fake:2` -> the block named `fake` on this page and the step 2: the address of one step of a named block. */
function linkedStep(hash: string) {
  const named = /^#([a-z][\w-]*):(\d+)$/i.exec(hash);
  const target = named && document.querySelector<PwnHeap>(`pwn-heap[data-id="${named[1]}"]`);
  return target ? { target, step: Number(named![2]) } : undefined;
}

/** The page was opened at the address of a step, by a link on another page or a bookmark: show it. */
function arrive(scroll: boolean) {
  const linked = linkedStep(location.hash);
  if (!linked) return;
  linked.target.goTo(linked.step);
  // No element has such an id, so the browser scrolled nowhere on its own.
  if (scroll) linked.target.scrollIntoView({ behavior: 'instant', block: 'center' });
}

if (!customElements.get('pwn-heap')) {
  customElements.define('pwn-heap', PwnHeap);
  arrive(true);
  // Going back or forward restores the scroll position the reader left; only a new visit jumps to the block.
  let returning = false;
  document.addEventListener('astro:before-swap', (event) => {
    returning = event.navigationType === 'traverse';
  });
  document.addEventListener('astro:after-swap', () => arrive(!returning));
  // [ดูตอน free](#fake:3) in the text shows that step. Capture phase, so the page router does not treat it as a jump.
  document.addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
      const linked = linkedStep(link?.getAttribute('href') ?? '');
      if (!linked) return;
      event.preventDefault();
      linked.target.goTo(linked.step);
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      linked.target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
    },
    true,
  );
}

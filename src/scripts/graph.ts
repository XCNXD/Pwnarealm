/**
 * <pwn-graph>: what a reader can do with a ```graph block (drawn by src/lib/blocks/graph.ts).
 *
 * The page holds the drawing and the route of the first case. `data-program` holds the listing cut
 * into blocks, the cases and paths (`starts`) and which instructions follow a ```bits block
 * (`watch`, by instruction number). This element runs the listing again (src/lib/blocks/asm.ts)
 * when the reader picks a case or flips a watched bit, lights the route up in the graph and in
 * the code view, says why below them, and zooms and pans the graph.
 *
 * A watched instruction follows the ```bits card whose `data-id` it names. While the card shows
 * the byte it was given, the instruction is the one of the listing. Otherwise it is the first
 * `code` in the name the card gives the byte it shows now; a name without one, or no name, is a
 * byte that is no instruction any more. src/scripts/bits.ts sends `CHANGE` on every click; what a
 * card shows right now is read from it when this element lands in the page.
 *
 * A custom element, because it has to fit the drawing to its column and catch up with its bits
 * blocks the moment its HTML is there: on a first load, and each time the editor's preview
 * replaces the article.
 */
import { run, targetOf, tokens } from '../lib/blocks/asm.ts';
import type { Patch, Program, Route, Start } from '../lib/blocks/asm.ts';
import { CHANGE } from '../lib/blocks/bits.ts';
import type { BitsChange } from '../lib/blocks/bits.ts';

const ZOOM = { least: 0.25, most: 2, step: 1.25 };
/** How far, in px, the pointer has to travel before a press becomes a drag. */
const SLACK = 4;

interface Listing extends Program {
  starts: Start[];
  /** Instruction number -> the id of the ```bits block it follows. */
  watch: Record<string, string>;
}

/** Plain text with `code` spans, as DOM nodes. */
const inline = (text: string) => text.split('`').map((part, i) => (i % 2 ? Object.assign(document.createElement('code'), { textContent: part }) : part));

class PwnGraph extends HTMLElement {
  #listing: Listing = { ins: [], blocks: [], targets: {}, starts: [], watch: {} };
  #patches = new Map<number, Patch>();
  #start = 0;
  #zoom = 1;
  /** What a change of width keeps true: the drawing fits the column, or all of it is in view. Nothing once the reader zooms. */
  #fit: 'width' | 'all' | undefined = 'width';
  #width = 0;
  #dragged = false;
  #resize = new ResizeObserver(() => this.#resized());

  constructor() {
    super();
    this.addEventListener('click', (event) => this.#click(event));
    this.addEventListener('pointerdown', (event) => this.#grab(event));
    this.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.#pick(null);
    });
  }

  connectedCallback() {
    this.#listing = JSON.parse(this.dataset.program!);
    this.#resize.observe(this);
    this.follow();
  }

  disconnectedCallback() {
    this.#resize.disconnect();
  }

  get #view() {
    return this.querySelector<HTMLElement>('.gr-view')!;
  }
  get #canvas() {
    return this.querySelector<HTMLElement>('.gr-canvas')!;
  }

  watches(id: string) {
    return Object.values(this.#listing.watch).includes(id);
  }

  /** Reads what every watched instruction is right now from its ```bits card, and draws again if one changed. */
  follow() {
    const cards = [...document.querySelectorAll<HTMLElement>('.blk-bits[data-id]')];
    const patches = new Map<number, Patch>();
    for (const [at, id] of Object.entries(this.#listing.watch)) {
      const card = cards.find((bits) => bits.dataset.id === id);
      const now = card?.dataset.now ?? card?.dataset.start;
      if (!card || now === card.dataset.value) continue;
      const name = [...card.querySelectorAll<HTMLElement>('.bt-names [data-byte]')].find((named) => named.dataset.byte === now);
      const code = name?.querySelector('code')?.textContent;
      patches.set(Number(at), code ? { text: code, bad: false } : { text: name?.textContent || '(bad)', bad: true });
    }
    const same = patches.size === this.#patches.size && [...patches].every(([at, patch]) => this.#patches.get(at)?.text === patch.text);
    if (same) return;
    this.#patches = patches;
    this.#show();
  }

  #show() {
    const { ins, starts, watch } = this.#listing;
    const isTarget = (word: string) => targetOf(this.#listing, word) !== undefined;
    // The same instruction stands in its box and in the code view.
    for (const at of Object.keys(watch)) {
      const patch = this.#patches.get(Number(at));
      const words = patch?.bad ? [{ kind: 'say', text: patch.text }] : tokens(patch?.text ?? ins[Number(at)], isTarget);
      for (const line of this.querySelectorAll<HTMLElement>(`.gr-ins[data-i="${at}"]`)) {
        line.toggleAttribute('data-patched', patch !== undefined);
        // A box sized without knowing its ```bits block cuts a long line short; the whole of it is in the tip.
        line.title = patch?.text ?? '';
        line.querySelector('.gr-text')!.replaceChildren(
          ...words.map((word) => (word.kind ? Object.assign(document.createElement('span'), { className: `gr-${word.kind}`, textContent: word.text }) : word.text)),
        );
      }
    }
    for (const tab of this.querySelectorAll<HTMLElement>('.gr-tab')) tab.setAttribute('aria-pressed', String(Number(tab.dataset.case) === this.#start));

    const start = starts[this.#start];
    if (!start) return;
    const route: Route = run(this.#listing, start, this.#patches);
    const canvas = this.#canvas;
    for (const lit of this.querySelectorAll<HTMLElement | SVGElement>('[data-on]')) {
      lit.removeAttribute('data-on');
      lit.removeAttribute('data-end');
      lit.removeAttribute('data-stop');
      lit.style.removeProperty('--i');
    }
    const boxes = [...canvas.querySelectorAll<HTMLElement>('.gr-block')];
    const wires = [...canvas.querySelectorAll<SVGElement>('.gr-wire')];
    // A block a loop passes again lights up the first time round.
    const light = (item: HTMLElement | SVGElement | undefined, order: number) => {
      if (!item || item.hasAttribute('data-on')) return;
      item.setAttribute('data-on', '');
      item.style.setProperty('--i', String(order));
    };
    route.blocks.forEach((block, at) => {
      light(boxes[block], 2 * at);
      const next = String(route.blocks[at + 1]);
      for (const wire of wires) if (wire.dataset.from === String(block) && wire.dataset.to === next) light(wire, 2 * at + 1);
    });
    const ended = ['crash', 'unknown', 'loop'].includes(route.end) ? route.end : undefined;
    if (ended) boxes[route.blocks.at(-1)!]?.setAttribute('data-end', ended);
    const done = new Set(route.ins.map(String));
    for (const line of this.querySelectorAll<HTMLElement>('.gr-ins')) {
      line.toggleAttribute('data-on', done.has(line.dataset.i!));
      if (ended && line.dataset.i === String(route.at)) line.dataset.stop = ended;
    }
    this.querySelector('.gr-route')?.replaceChildren(
      ...route.notes.map((note) => {
        const item = document.createElement('li');
        item.append(...inline(note));
        return item;
      }),
    );

    // Reading the layout between removing and setting starts the animation again.
    canvas.removeAttribute('data-play');
    void canvas.offsetWidth;
    canvas.setAttribute('data-play', '');
  }

  #click(event: MouseEvent) {
    const target = event.target as Element;
    // The press that ends a drag is not a press on what happens to be under it.
    if (this.#dragged) {
      this.#dragged = false;
      return;
    }
    const face = target.closest<HTMLElement>('[data-gr-face]')?.dataset.grFace;
    if (face) this.#face(face);
    const zoom = target.closest<HTMLElement>('[data-gr-zoom]')?.dataset.grZoom;
    if (zoom === 'fit') {
      this.#fit = 'all';
      this.#scale(this.#fitted('all'));
    } else if (zoom) {
      this.#fit = undefined;
      this.#scale(this.#zoom * (zoom === 'in' ? ZOOM.step : 1 / ZOOM.step));
    }
    const tab = target.closest<HTMLElement>('.gr-tab');
    if (tab) {
      this.#start = Number(tab.dataset.case);
      this.#show();
    }
    // Not while the reader is selecting text in a box.
    if (target.closest('.gr-view') && !getSelection()?.toString()) this.#pick(target.closest<HTMLElement>('.gr-block'));
  }

  /** The graph, or the same listing as text. */
  #face(face: string) {
    this.dataset.face = face;
    this.#view.hidden = face !== 'graph';
    this.querySelector<HTMLElement>('.gr-list')!.hidden = face !== 'code';
    for (const button of this.querySelectorAll<HTMLElement>('[data-gr-face]')) button.setAttribute('aria-pressed', String(button.dataset.grFace === face));
    // The column may have changed its width while the graph was away.
    this.#width = 0;
    this.#resized();
  }

  /** Brings out the arrows into and out of a block; the same block again, or none, puts them back. */
  #pick(block: HTMLElement | null) {
    const canvas = this.#canvas;
    const picked = block?.hasAttribute('data-pick') ? undefined : block?.dataset.block;
    for (const old of canvas.querySelectorAll('[data-pick]')) old.removeAttribute('data-pick');
    for (const button of canvas.querySelectorAll('.gr-name')) button.setAttribute('aria-pressed', 'false');
    canvas.toggleAttribute('data-picked', picked !== undefined);
    if (!block || picked === undefined) return;
    block.setAttribute('data-pick', '');
    block.querySelector('.gr-name')!.setAttribute('aria-pressed', 'true');
    for (const wire of canvas.querySelectorAll<SVGElement>('.gr-wire')) {
      if (wire.dataset.from === picked || wire.dataset.to === picked) wire.setAttribute('data-pick', '');
    }
  }

  /** Dragging with the mouse moves a drawing that is larger than its window. A finger scrolls it already. */
  #grab(event: PointerEvent) {
    const view = this.#view;
    const target = event.target as Element;
    this.#dragged = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || !view.hasAttribute('data-pan') || !view.contains(target)) return;
    // A press on the view itself outside its content is a press on a scrollbar.
    if (target === view && (event.offsetX >= view.clientWidth || event.offsetY >= view.clientHeight)) return;
    const from = { x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
    const move = (now: PointerEvent) => {
      const [dx, dy] = [now.clientX - from.x, now.clientY - from.y];
      if (!this.#dragged && Math.hypot(dx, dy) < SLACK) return;
      this.#dragged = true;
      view.setAttribute('data-drag', '');
      view.scrollTo(from.left - dx, from.top - dy);
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      view.removeAttribute('data-drag');
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  }

  #resized() {
    const width = this.offsetWidth;
    // Zero inside a closed tab or a folded box, and nothing to fit while the code view is up; this runs again when that changes.
    if (!width || width === this.#width || this.#view.hidden) return;
    this.#width = width;
    this.#scale(this.#fit ? this.#fitted(this.#fit) : this.#zoom);
  }

  /** The zoom at which the drawing is as wide as the window, or wholly inside it; never larger than life. */
  #fitted(what: 'width' | 'all') {
    const view = this.#view;
    const canvas = this.#canvas;
    const tallest = parseFloat(getComputedStyle(view).maxHeight) || Infinity;
    const zoom = Math.min(1, view.offsetWidth / canvas.offsetWidth);
    if (what === 'all') return Math.min(zoom, tallest / canvas.offsetHeight);
    if (canvas.offsetHeight * zoom <= tallest) return zoom;
    // Still too tall: the scrollbar down the side takes its width from the drawing.
    view.style.overflowY = 'scroll';
    const room = view.clientWidth;
    view.style.overflowY = '';
    return Math.min(1, room / canvas.offsetWidth);
  }

  #scale(zoom: number) {
    const view = this.#view;
    const canvas = this.#canvas;
    // Rounded down, so a fitted drawing is never a fraction of a pixel too wide.
    const next = Math.floor(Math.min(ZOOM.most, Math.max(ZOOM.least, zoom)) * 1000) / 1000;
    // What is in the middle of the window stays there.
    const middle = { x: (view.scrollLeft + view.clientWidth / 2) / this.#zoom, y: (view.scrollTop + view.clientHeight / 2) / this.#zoom };
    this.#zoom = next;
    this.dataset.zoom = String(Math.round(next * 100));
    canvas.style.transform = next === 1 ? '' : `scale(${next})`;
    const sizer = canvas.parentElement!;
    sizer.style.width = `${canvas.offsetWidth * next}px`;
    sizer.style.height = `${canvas.offsetHeight * next}px`;
    view.scrollTo(middle.x * next - view.clientWidth / 2, middle.y * next - view.clientHeight / 2);
    view.toggleAttribute('data-pan', view.scrollWidth > view.clientWidth || view.scrollHeight > view.clientHeight);
    for (const button of this.querySelectorAll<HTMLButtonElement>('[data-gr-zoom]')) {
      button.disabled = (button.dataset.grZoom === 'in' && next >= ZOOM.most) || (button.dataset.grZoom === 'out' && next <= ZOOM.least);
    }
  }
}

if (!customElements.get('pwn-graph')) {
  customElements.define('pwn-graph', PwnGraph);
  document.addEventListener(CHANGE, (event) => {
    const { id } = (event as CustomEvent<BitsChange>).detail;
    for (const graph of document.querySelectorAll<PwnGraph>('pwn-graph')) if (graph.watches(id)) graph.follow();
  });
}

/**
 * The "รันใหม่" button of a ```vmmap block with `aslr: on` (src/lib/blocks/vmmap.ts).
 *
 * The page holds the map as it was pasted; every address keeps its original in `data-addr`. A new
 * run places the parts of the process that Linux randomises on their own: the PIE binary, the heap
 * behind it, the mmap area with every library, and the stack. Regions of one part move together,
 * which is the point of the exercise: addresses change, offsets do not.
 */
import { humanSize } from '../lib/blocks/vmmap.ts';

const PAGE = 0x1000n;
/** brk starts up to 32 MB past the end of the binary. */
const HEAP_PAGES = 0x2000;

type Span = readonly [low: bigint, high: bigint];
/** Where each part may land, for 64-bit and 32-bit processes on x86. */
const LAYOUT = {
  wide: {
    pie: [0x555555554000n, 0x565600000000n],
    mmap: [0x7f0000000000n, 0x7ffc00000000n],
    stack: [0x7ffc00000000n, 0x7ffffffff000n],
  },
  narrow: {
    pie: [0x56555000n, 0x56700000n],
    mmap: [0xf7400000n, 0xf7ff0000n],
    stack: [0xff800000n, 0xfffff000n],
  },
} satisfies Record<string, Record<string, Span>>;

interface Region {
  el: HTMLElement;
  start: bigint;
  end: bigint;
  moves: string;
}

const lowest = (values: bigint[]) => values.reduce((a, b) => (b < a ? b : a));
const highest = (values: bigint[]) => values.reduce((a, b) => (b > a ? b : a));

function regionsOf(root: Element): Region[] {
  return [...root.querySelectorAll<HTMLElement>('.vm-region')].map((el) => ({
    el,
    start: BigInt(el.dataset.start!),
    end: BigInt(el.dataset.end!),
    moves: el.dataset.moves!,
  }));
}

/** A random page-aligned start that keeps `size` bytes inside the span. */
function place(size: bigint, [low, high]: Span): bigint {
  const pages = Math.max(1, Number((high - low - size) / PAGE));
  return low + BigInt(Math.floor(Math.random() * pages)) * PAGE;
}

/** How far each part moves in a new run. Parts that are missing, and `fixed` ones, have no entry. */
function roll(regions: Region[]): Map<string, bigint> {
  const layout = regions.some((region) => region.end > 0xffffffffn) ? LAYOUT.wide : LAYOUT.narrow;
  const shift = new Map<string, bigint>();
  for (const part of ['pie', 'mmap', 'stack'] as const) {
    const moving = regions.filter((region) => region.moves === part);
    if (!moving.length) continue;
    const low = lowest(moving.map((region) => region.start));
    shift.set(part, place(highest(moving.map((region) => region.end)) - low, layout[part]) - low);
  }
  const heap = regions.filter((region) => region.moves === 'heap').map((region) => region.start);
  if (heap.length) {
    const start = lowest(heap);
    // The heap follows the binary wherever that went, so it needs the binary's new end.
    const binary = regions
      .filter((region) => (region.moves === 'pie' || region.moves === 'fixed') && region.end <= start)
      .map((region) => region.end + (shift.get(region.moves) ?? 0n));
    const base = binary.length ? highest(binary) : start;
    shift.set('heap', base + BigInt(Math.floor(Math.random() * HEAP_PAGES)) * PAGE - start);
  }
  return shift;
}

/** Write the addresses of a run into the card; an empty `shift` is the map as it was pasted. */
function show(card: HTMLElement, regions: Region[], shift: Map<string, bigint>) {
  const by = (region: Region) => shift.get(region.moves) ?? 0n;
  const changed: HTMLElement[] = [];
  for (const region of regions) {
    for (const el of region.el.querySelectorAll<HTMLElement>('[data-addr]')) {
      const text = `0x${(BigInt(el.dataset.addr!) + by(region)).toString(16)}`;
      if (text === el.textContent) continue;
      el.textContent = text;
      changed.push(el);
    }
  }
  for (const gap of card.querySelectorAll<HTMLElement>('.vm-gap')) {
    const above = regionsOf(gap.previousElementSibling!).at(-1)!;
    const below = regionsOf(gap.nextElementSibling!)[0];
    const size = below.start + by(below) - (above.end + by(above));
    gap.hidden = size <= 0n;
    gap.querySelector('[data-vm-gap]')!.textContent = size > 0n ? humanSize(size) : '';
  }
  for (const el of card.querySelectorAll('[data-moved]')) el.removeAttribute('data-moved');
  // Reading the layout between removing and setting restarts the flash on an address that moves again.
  void card.offsetWidth;
  for (const el of changed) el.setAttribute('data-moved', '');
  const reset = card.querySelector<HTMLButtonElement>('[data-vm-reset]')!;
  // The reset button is about to disappear; whoever pressed it with the keyboard stays in the card.
  if (shift.size === 0 && document.activeElement === reset) card.querySelector<HTMLElement>('[data-vm-roll]')!.focus();
  reset.disabled = shift.size === 0;
}

// Delegated: the editor's preview replaces the block's HTML on every keystroke.
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest('[data-vm-roll], [data-vm-reset]');
  const card = button?.closest<HTMLElement>('.blk-vmmap');
  if (!button || !card) return;
  const regions = regionsOf(card);
  show(card, regions, button.hasAttribute('data-vm-roll') ? roll(regions) : new Map());
});

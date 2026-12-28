/**
 * What a reader can do with a ```payload card (drawn by src/lib/blocks/payload.ts): switch between
 * its views, pick a piece for the panel to explain, see where else that piece is drawn, and pour the
 * bytes into a memory playground.
 *
 * Everything is delegated from `document`: the editor's live preview replaces the cards on every
 * keystroke, and client navigation swaps the page under a module that runs only once.
 */

interface Playground extends HTMLElement {
  /** False when the diagram is not a playground. */
  fill(bytes: Uint8Array): boolean;
}

const FILL_LABEL = 'ลองใส่ใน memory';

function showView(button: HTMLElement) {
  const card = button.closest<HTMLElement>('.blk-payload')!;
  card.dataset.view = button.dataset.view;
  for (const tab of card.querySelectorAll('.pl-tabs > [data-view]')) tab.setAttribute('aria-pressed', String(tab === button));
}

/** The panel shows the piece that is selected, unless another one is under the pointer (payload.css). */
function selectPiece(segment: HTMLElement) {
  for (const other of segment.parentElement!.querySelectorAll('.pl-seg')) other.setAttribute('aria-pressed', String(other === segment));
  const card = segment.closest('.blk-payload')!;
  for (const part of card.querySelectorAll<HTMLElement>('.pl-seg, .pl-detail')) {
    part.toggleAttribute('data-selected', part.dataset.piece === segment.dataset.piece);
  }
}

function fillMemory(button: HTMLElement) {
  const target = document.querySelector<Playground>(`pwn-memory[data-id="${CSS.escape(button.dataset.fill!)}"]`);
  const bytes = Uint8Array.from(button.dataset.bytes!.match(/../g)!, (byte) => parseInt(byte, 16));
  // The id may be mistyped, or name a diagram that takes no input.
  if (!target?.fill(bytes)) {
    button.textContent = 'ไม่พบ memory ที่รับ input ชื่อนี้';
    setTimeout(() => (button.textContent = FILL_LABEL), 1500);
    return;
  }
  button.closest('details')!.open = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  // Lands in the playground's text field, where the reader can go on editing the bytes.
  target.focus({ preventScroll: true });
}

/** Closes every open menu of a card except the one that holds `inside`. */
function closeMenus(inside?: Node) {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>('.pl-more[open]')) if (!inside || !menu.contains(inside)) menu.open = false;
}

document.addEventListener('click', (event) => {
  const target = event.target as Element;
  closeMenus(target);
  const button = target.closest<HTMLElement>('.blk-payload :is(.pl-tabs > [data-view], [data-fill], .pl-seg)');
  if (!button) return;
  if (button.dataset.fill) fillMemory(button);
  else if (button.dataset.view) showView(button);
  else selectPiece(button);
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  // Focus inside the menu would be lost with it.
  const menu = document.activeElement?.closest('.pl-more[open]');
  closeMenus();
  menu?.querySelector('summary')!.focus();
});

/** Everything on the page that currently shows the piece under the pointer, or the one with focus. */
let lit: Element[] = [];

// A segment, its panel, its bytes on the stack and its chip all carry the same data-piece.
function light(event: Event) {
  // Tabbing scrolls the strip under a mouse that lies still, which is no reason to leave the piece with focus.
  const piece =
    (event.target as Element).closest<HTMLElement>('.blk-payload [data-piece]') ?? document.querySelector<HTMLElement>('.pl-seg:focus-visible');
  if (piece && lit.includes(piece)) return;
  for (const element of lit) element.removeAttribute('data-lit');
  lit = piece ? [...piece.closest('.blk-payload')!.querySelectorAll(`[data-piece="${piece.dataset.piece}"]`)] : [];
  for (const element of lit) element.setAttribute('data-lit', '');
}
document.addEventListener('pointerover', light);
document.addEventListener('focusin', light);

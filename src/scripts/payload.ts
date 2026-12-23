/**
 * What a reader can do with a ```payload card (drawn by src/lib/blocks/payload.ts): switch between
 * its views, see which row belongs to a ribbon segment, and pour the bytes into a memory playground.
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
  for (const tab of card.querySelectorAll('[data-view]')) tab.setAttribute('aria-pressed', String(tab === button));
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
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  // Lands in the playground's text field, where the reader can go on editing the bytes.
  target.focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('.blk-payload [data-view], .blk-payload [data-fill]');
  if (!button) return;
  if (button.dataset.fill) fillMemory(button);
  else showView(button);
});

/** Everything on the page that currently shows the hovered piece. */
let lit: Element[] = [];

// A segment, its row, its bytes on the stack and its chip all carry the same data-piece.
document.addEventListener('pointerover', (event) => {
  const piece = (event.target as Element).closest<HTMLElement>('.blk-payload [data-piece]');
  if (piece && lit.includes(piece)) return;
  for (const element of lit) element.removeAttribute('data-lit');
  lit = piece ? [...piece.closest('.blk-payload')!.querySelectorAll(`[data-piece="${piece.dataset.piece}"]`)] : [];
  for (const element of lit) element.setAttribute('data-lit', '');
});

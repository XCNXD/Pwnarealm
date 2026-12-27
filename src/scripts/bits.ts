/**
 * Flipping the cells of a ```bits block (drawn by src/lib/blocks/bits.ts).
 *
 * The card carries the byte in `data-value`, the state it starts in in `data-start` and, when the
 * author set one, the most bits that may differ in `data-flips`. What the reader has made of the
 * byte is kept in `data-now`. The names the author gave to values wait, hidden, in `.bt-names`.
 */
import { BITS, bitsOf, char, has, hex, shift } from '../lib/blocks/bits.ts';

const code = (text: string) => (text ? [Object.assign(document.createElement('code'), { textContent: text })] : []);

/** One row of the sum, written the way the block drew it: the bits of `mask` set apart. */
function write(card: HTMLElement, kind: string, byte: number, mask: number, meaning: Node[]) {
  const row = card.querySelector(`[data-row="${kind}"]`)!;
  const digits = BITS.map((bit) => {
    const digit = has(byte, bit) ? '1' : '0';
    return has(mask, bit) ? Object.assign(document.createElement('b'), { textContent: digit }) : digit;
  });
  row.querySelector('.bt-bin')!.replaceChildren(...digits);
  row.querySelector('.bt-hex')!.textContent = hex(byte);
  row.querySelector('.bt-name')!.replaceChildren(...meaning);
}

function show(card: HTMLElement, value: number, now: number) {
  const mask = value ^ now;
  for (const cell of card.querySelectorAll<HTMLElement>('.bt-bit')) {
    const bit = Number(cell.dataset.bit);
    cell.setAttribute('aria-pressed', String(has(now, bit)));
    cell.toggleAttribute('data-flipped', has(mask, bit));
    cell.querySelector('.bt-digit')!.textContent = has(now, bit) ? '1' : '0';
  }
  const name = card.querySelector(`.bt-names [data-byte="${now}"]`);
  write(card, 'mask', mask, mask, code(shift(mask)));
  write(card, 'result', now, mask, name ? [...name.cloneNode(true).childNodes] : code(char(now)));
}

// Delegated: the editor's preview replaces the block's HTML on every keystroke.
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('.bt-bit, [data-bt-reset]');
  const card = button?.closest<HTMLElement>('.blk-bits');
  if (!button || !card) return;
  const value = Number(card.dataset.value);
  const start = Number(card.dataset.start);
  const now = Number(card.dataset.now ?? start);
  const limit = Number(card.dataset.flips ?? BITS.length);

  let next = start;
  let refused = false;
  if (button.dataset.bit) {
    const bit = 1 << Number(button.dataset.bit);
    // With a single flip allowed, a click on another bit moves the flip there instead of adding one.
    next = limit === 1 && !((value ^ now) & bit) ? value ^ bit : now ^ bit;
    refused = bitsOf(value ^ next).length > limit;
    if (refused) next = now;
  }
  card.dataset.now = String(next);
  show(card, value, next);
  const note = card.querySelector<HTMLElement>('.bt-note');
  if (note) note.hidden = !refused;
  card.querySelector<HTMLButtonElement>('[data-bt-reset]')!.disabled = next === start;
});

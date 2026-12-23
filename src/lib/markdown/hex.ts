import { defineHastPlugin } from 'satteri';
import type { Hast } from '../blocks/shared.ts';

/**
 * Inline code that is exactly a hex number, `0x401136` or `-0x18`, explains itself when the
 * reader points at it: decimal, the bytes as they lie in memory, and what else it could mean.
 * The facts are worked out here and travel as data attributes; src/scripts/reader.ts only
 * shows them in a popup.
 */
const HEX = /^(-?)0x([0-9a-f]{1,16})$/i;
const WIDTHS = [1, 2, 4, 8];

interface HexFacts {
  dec: string;
  /** Size in bytes the number is shown at: the smallest of 1, 2, 4, 8 that holds what was written. */
  width: number;
  /** Bytes in memory order, `36 11 40 00`. */
  le: string;
  /** The bytes as text, when every one of them is a printable character. */
  ascii?: string;
  /** The value read as a signed number, when the top bit of the width is set. */
  signed?: string;
}

function hexFacts(text: string): HexFacts | undefined {
  const match = HEX.exec(text);
  if (!match) return;
  const negative = match[1] === '-';
  const magnitude = BigInt(`0x${match[2]}`);
  // Below the smallest 64-bit number there are no bytes to show.
  if (negative && magnitude > 1n << 63n) return;
  // Leading zeros count: `0x00000001` is written as four bytes. A negative number also needs its sign bit.
  const fits = (width: number) =>
    width * 2 >= match[2].length && (!negative || magnitude <= 1n << BigInt(width * 8 - 1));
  const width = WIDTHS.find(fits) ?? 8;
  const bits = width * 8;
  const stored = BigInt.asUintN(bits, negative ? -magnitude : magnitude);
  const bytes = Array.from({ length: width }, (_, i) => Number((stored >> BigInt(i * 8)) & 0xffn));

  // Text is only worth showing for the bytes that were written, not for the zero padding above them.
  const used = bytes.slice(0, Math.ceil(magnitude.toString(16).length / 2));
  const printable = !negative && magnitude > 0n && used.every((byte) => byte >= 0x20 && byte <= 0x7e);
  const topBit = !negative && stored >> BigInt(bits - 1) === 1n;
  return {
    dec: `${negative ? '-' : ''}${magnitude}`,
    width,
    le: bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' '),
    ascii: printable ? String.fromCharCode(...used) : undefined,
    signed: topBit ? String(BigInt.asIntN(bits, stored)) : undefined,
  };
}

const SKIP = /^(?:a|pre|h[1-6])$/;

export const hexValues = defineHastPlugin({
  name: 'pwnarealm-hex-values',
  element: {
    filter: ['code'],
    visit(node, ctx) {
      const { children = [], properties = {} } = node as Hast;
      if (children.length !== 1 || children[0].type !== 'text') return;
      const facts = hexFacts(children[0].value ?? '');
      if (!facts) return;
      // A heading or a link is already something to click, and a code block is not prose.
      for (let up = ctx.parent(node) as Hast | undefined; up; up = ctx.parent(up as never) as Hast | undefined) {
        if (SKIP.test(up.tagName ?? '')) return;
      }
      const classes = Array.isArray(properties.className) ? properties.className : [];
      ctx.setProperty(node, 'className', [...classes, 'hx']);
      ctx.setProperty(node, 'tabIndex', 0);
      ctx.setProperty(node, 'dataDec', facts.dec);
      ctx.setProperty(node, 'dataWidth', facts.width);
      ctx.setProperty(node, 'dataLe', facts.le);
      if (facts.ascii !== undefined) ctx.setProperty(node, 'dataAscii', facts.ascii);
      if (facts.signed !== undefined) ctx.setProperty(node, 'dataSigned', facts.signed);
    },
  },
});

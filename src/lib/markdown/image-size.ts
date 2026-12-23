import { closeSync, openSync, readSync } from 'node:fs';

/**
 * The pixel size of an image file, read from its header: PNG, GIF, WebP, AVIF, JPEG, and an SVG
 * that states its size. Nothing is decoded and no more of the file is read than the header
 * takes. undefined for a file that is missing, cut short, or of a kind not known here.
 */
export interface Size {
  width: number;
  height: number;
}

/** Read up front: every header but a JPEG's, whose size comes after its metadata, lies within this. */
const HEAD = 4096;
/** JPEG frame headers, SOF0 to SOF15. The three left out share the number range but are tables. */
const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

function png(head: Buffer): Size | undefined {
  if (head.readUInt32BE(0) !== 0x89504e47 || head.toString('latin1', 12, 16) !== 'IHDR') return undefined;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

function gif(head: Buffer): Size | undefined {
  if (head.toString('latin1', 0, 4) !== 'GIF8') return undefined;
  return { width: head.readUInt16LE(6), height: head.readUInt16LE(8) };
}

/** Three encodings share the container; each keeps the size in its own place. */
function webp(head: Buffer): Size | undefined {
  if (head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WEBP') return undefined;
  const kind = head.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: head.readUIntLE(24, 3) + 1, height: head.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8 ') return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff };
  if (kind !== 'VP8L') return undefined;
  const packed = head.readUInt32LE(21);
  return { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
}

/**
 * An `ispe` box holds a width and a height. A file has one per image inside it (a thumbnail,
 * the tiles of a large picture); the largest is the picture itself.
 */
function avif(head: Buffer): Size | undefined {
  if (head.toString('latin1', 4, 8) !== 'ftyp' || !/avi[fs]/.test(head.toString('latin1', 8, 32))) return undefined;
  let best: Size | undefined;
  for (let at = head.indexOf('ispe'); at !== -1 && at + 16 <= head.length; at = head.indexOf('ispe', at + 4)) {
    const size = { width: head.readUInt32BE(at + 8), height: head.readUInt32BE(at + 12) };
    if (!best || size.width * size.height > best.width * best.height) best = size;
  }
  return best;
}

/**
 * Only a size written in the file as plain pixels. With a `viewBox` alone an SVG fills the room it
 * is given; a size made up from the viewBox would shrink such a drawing to its coordinate numbers.
 */
function svg(head: Buffer): Size | undefined {
  const tag = /<svg\b[^>]*>/i.exec(head.toString('utf8'))?.[0];
  const pixels = (name: string) => Number(new RegExp(String.raw`\s${name}\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']`, 'i').exec(tag ?? '')?.[1]);
  const size = { width: Math.round(pixels('width')), height: Math.round(pixels('height')) };
  return size.width && size.height ? size : undefined;
}

/** A photo taken with the camera on its side is stored unturned, with a note (EXIF orientation 5 to 8) that browsers follow. */
function turned(segment: Buffer): boolean {
  if (segment.toString('latin1', 0, 6) !== 'Exif\0\0') return false;
  const tiff = segment.subarray(6);
  const little = tiff[0] === 0x49;
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const first = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (first + 2 > tiff.length) return false;
  for (let entry = first + 2, left = u16(first); left > 0 && entry + 12 <= tiff.length; entry += 12, left--) {
    if (u16(entry) === 0x0112) return u16(entry + 8) >= 5 && u16(entry + 8) <= 8;
  }
  return false;
}

/** Hops from segment to segment until the frame header, without reading the metadata between. */
function jpeg(fd: number, head: Buffer): Size | undefined {
  if (head.readUInt16BE(0) !== 0xffd8) return undefined;
  const buffer = Buffer.alloc(HEAD);
  let sideways = false;
  for (let pos = 2; ; ) {
    if (readSync(fd, buffer, 0, 4, pos) < 4 || buffer[0] !== 0xff) return undefined;
    const marker = buffer[1];
    const length = buffer.readUInt16BE(2);
    if (marker === 0xff) {
      // A fill byte in front of the real marker.
      pos++;
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      // Markers that stand alone, with no length after them.
      pos += 2;
    } else if (isFrame(marker)) {
      if (readSync(fd, buffer, 0, 5, pos + 4) < 5) return undefined;
      const [height, width] = [buffer.readUInt16BE(1), buffer.readUInt16BE(3)];
      return sideways ? { width: height, height: width } : { width, height };
    } else if (marker === 0xda) {
      // The picture data starts and no frame header came before it.
      return undefined;
    } else {
      if (marker === 0xe1) sideways ||= turned(buffer.subarray(0, readSync(fd, buffer, 0, Math.min(length - 2, HEAD), pos + 4)));
      pos += 2 + length;
    }
  }
}

export function imageSize(file: string): Size | undefined {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return undefined;
  }
  try {
    // Zeroed, so a file shorter than a header is read as a wrong header, not as leftover memory.
    const head = Buffer.alloc(HEAD);
    readSync(fd, head, 0, HEAD, 0);
    const size = png(head) ?? gif(head) ?? webp(head) ?? avif(head) ?? jpeg(fd, head) ?? svg(head);
    return size && size.width > 0 && size.height > 0 ? size : undefined;
  } catch {
    // A header that points past the end of a damaged file.
    return undefined;
  } finally {
    closeSync(fd);
  }
}

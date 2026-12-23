import fs from 'node:fs/promises';
import path from 'node:path';
import { CONTENT, describe } from './entries.ts';
import { listFiles, listMarkdown, toPosix, withLock, writeAtomic } from './files.ts';

/** Cloudflare's redirect list: `/from /to 301`, one rule per line. */
const REDIRECTS = 'public/_redirects';
/** `/blog/<id>/` or `/pwnbook/<id>/`: the address of an entry. */
export const ENTRY_URL = /^\/(?:blog|pwnbook)\/[^\s?#]+\/$/;

export interface Move {
  from: string;
  to: string;
  /** The old address was on the live site, so readers and search engines may still hold it. */
  published: boolean;
}

/**
 * The redirect list after an entry moved and with `live` being every address that exists now.
 * - A rule that led to the old address leads to the new one: no chains.
 * - A rule whose source is a page again would hide that page, so it goes.
 * - The move itself becomes a rule when the old address was published.
 * Comments, blank lines and wildcard rules written by hand are kept as they are.
 */
export function reviseRedirects(text: string, live: Set<string>, move?: Move): { text: string; added: boolean } {
  const sources = new Set<string>();
  const lines = text.split(/\r?\n/).flatMap((line) => {
    const [from, to, ...rest] = line.trim().split(/\s+/);
    if (!from || from.startsWith('#') || to === undefined) return [line];
    const target = move && to === move.from ? move.to : to;
    if (from === target || live.has(from)) return [];
    sources.add(from);
    return target === to ? [line] : [[from, target, ...rest].join(' ')];
  });
  while (lines.at(-1) === '') lines.pop();
  const added = move !== undefined && move.published && move.from !== move.to && !sources.has(move.from);
  if (added) lines.push(`${move.from} ${move.to} 301`);
  return { text: lines.length ? `${lines.join('\n')}\n` : '', added };
}

/** Bring public/_redirects up to date; true when the move got a rule. */
export async function updateRedirects(root: string, move?: Move) {
  const abs = path.join(root, REDIRECTS);
  return withLock([abs], async () => {
    const files = (await Promise.all([CONTENT.post, CONTENT.lesson].map((dir) => listMarkdown(path.join(root, dir))))).flat();
    const live = new Set(files.map((file) => describe(root, file).url));
    const before = await fs.readFile(abs, 'utf8').catch(() => '');
    const { text, added } = reviseRedirects(before, live, move);
    // Not for line ends alone: git may have checked the file out with CRLF.
    if (text.trimEnd() !== before.replace(/\r\n/g, '\n').trimEnd()) await writeAtomic(root, abs, text);
    return added;
  });
}

/** `url` where a link can hold it: after `(`, a quote or a space, with or without the last `/`, before `#`, `)` and the like. */
const linkTo = (url: string) =>
  new RegExp(`(?<![\\w/.:-])${url.replace(/\/$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?(?=[)#?"'\\s>\\]]|$)`, 'gm');

const linkSources = async (root: string) =>
  (await listFiles(path.join(root, 'src/content'))).filter((file) => /\.(?:md|ya?ml)$/.test(file));

/** Entries and data files that link to `url`, as repo paths. */
export async function inboundLinks(root: string, url: string) {
  const pattern = linkTo(url);
  const found: string[] = [];
  for (const file of await linkSources(root)) {
    if ((await fs.readFile(file, 'utf8')).search(pattern) !== -1) found.push(toPosix(path.relative(root, file)));
  }
  return found;
}

/** Point every link to `from` at `to`; the paths of the files that changed. */
export async function rewriteLinks(root: string, from: string, to: string) {
  const pattern = linkTo(from);
  const changed: string[] = [];
  for (const file of await linkSources(root)) {
    await withLock([file], async () => {
      const before = await fs.readFile(file, 'utf8');
      const after = before.replace(pattern, () => to);
      if (after === before) return;
      await writeAtomic(root, file, after);
      changed.push(toPosix(path.relative(root, file)));
    });
  }
  return changed;
}

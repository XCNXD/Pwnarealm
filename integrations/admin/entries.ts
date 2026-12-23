import { createHash } from 'node:crypto';
import path from 'node:path';
import { Document, isMap, parseDocument } from 'yaml';
import { HttpError } from './http.ts';
import { MEDIA_DIRS, readOr404, toPosix } from './files.ts';

export type Kind = 'post' | 'lesson';
export type Frontmatter = Record<string, unknown>;
export const CONTENT = { post: 'src/content/posts', lesson: 'src/content/pwnbook' } as const;
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SECTION = /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/;
/** `/blog/<id>/` or `/pwnbook/<id>/`: the address of an entry. */
export const ENTRY_URL = /^\/(blog|pwnbook)\/([^\s?#]+?)\/?$/;
const FRONTMATTER = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/;

/** Resolve a repo-relative Markdown path and refuse anything outside src/content. */
export function contentFile(root: string, rel: string | null | undefined) {
  if (!rel || typeof rel !== 'string') throw new HttpError(400, 'missing path');
  const abs = path.resolve(root, rel);
  const base = path.resolve(root, 'src/content') + path.sep;
  if (!abs.startsWith(base) || !abs.endsWith('.md')) throw new HttpError(400, `not a content file: ${rel}`);
  return abs;
}

/** Resolve a public URL like /images/x.png to its file and refuse anything outside the media folders. */
export function mediaFile(root: string, url: string | null) {
  if (!url) throw new HttpError(400, 'missing url');
  const abs = path.resolve(root, 'public', '.' + url);
  const ok = MEDIA_DIRS.some((dir) => abs.startsWith(path.resolve(root, dir) + path.sep));
  if (!ok) throw new HttpError(400, `not a media file: ${url}`);
  return abs;
}

export function describe(root: string, abs: string) {
  const rel = toPosix(path.relative(root, abs));
  const kind: Kind = rel.startsWith(CONTENT.post + '/') ? 'post' : 'lesson';
  const id = rel.slice(CONTENT[kind].length + 1, -'.md'.length);
  return { path: rel, kind, id, url: kind === 'post' ? `/blog/${id}/` : `/pwnbook/${id}/` };
}

export const sectionOf = (lessonId: string) => lessonId.slice(0, lessonId.lastIndexOf('/'));

export interface Parsed {
  /** The whole file with `\n` line ends, which is what the editor shows and offsets count in. */
  text: string;
  frontmatter: Frontmatter;
  body: string;
  /** The frontmatter as a YAML document, comments included; absent when the file has none or it is broken. */
  doc?: Document;
  /** Frontmatter that cannot be read. `line` counts in `text`. */
  error?: { message: string; line?: number };
}

export function parseEntry(source: string): Parsed {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = FRONTMATTER.exec(text);
  if (!match) return { text, frontmatter: {}, body: text };
  const body = text.slice(match[0].length).replace(/^\n/, '');
  // `merge` as Astro's own frontmatter parser has it; dates stay strings, as the form edits them.
  const doc = parseDocument(match[1] ?? '', { merge: true });
  const [failure] = doc.errors;
  if (failure) {
    // The position is given as our own `line`, counted in the file rather than inside the fence.
    const message = failure.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '');
    const line = failure.linePos ? failure.linePos[0].line + 1 : undefined;
    return { text, frontmatter: {}, body, error: { message: `frontmatter อ่านไม่ได้: ${message}`, line } };
  }
  if (doc.contents !== null && !isMap(doc.contents)) {
    return { text, frontmatter: {}, body, error: { message: 'frontmatter ต้องเป็นรายการแบบ ชื่อ: ค่า', line: 2 } };
  }
  return { text, frontmatter: (doc.toJS() ?? {}) as Frontmatter, body, doc };
}

/**
 * What a save has to name to replace a file: a hash of its text. Line ends do not count, because
 * git with `core.autocrlf` rewrites them on every checkout and rebase without the text changing.
 */
export const revOf = (parsed: Parsed) => createHash('sha1').update(parsed.text).digest('hex');

/** A file as it is on disk right now. */
export async function readEntry(root: string, abs: string) {
  const bytes = await readOr404(root, abs);
  const parsed = parseEntry(bytes.toString('utf8'));
  return { bytes, rev: revOf(parsed), ...parsed };
}

/**
 * The file text for `frontmatter` and `body`. Given the document the file has now, only the keys
 * whose value differs are touched, so comments, key order and quoting of the rest stay as written.
 */
export function serialize(frontmatter: Frontmatter, body: string, doc: Document = new Document({})) {
  const current = (doc.toJS() ?? {}) as Frontmatter;
  for (const key of Object.keys(current)) if (frontmatter[key] === undefined) doc.delete(key);
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value !== undefined && JSON.stringify(current[key]) !== JSON.stringify(value)) doc.set(key, value);
  }
  const yaml = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd();
  return `---\n${yaml}\n---\n\n${body.replace(/\r\n?/g, '\n').replace(/^\n+/, '')}`;
}

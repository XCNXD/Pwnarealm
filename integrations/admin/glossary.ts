import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Document, isMap, isSeq, parseDocument } from 'yaml';
import { TERM_LINK } from '../../src/lib/blocks/shared.ts';
import { glossarySchema } from '../../src/lib/schemas.ts';
import { createChecker } from './check.ts';
import { listMarkdown, toPosix, withLock, writeAtomic } from './files.ts';
import { HttpError } from './http.ts';

/** One entry of src/content/glossary.yaml as the Glossary tab of the editor reads and writes it. */
export interface GlossaryTerm {
  id: string;
  term: string;
  aliases: string[];
  short: string;
  link?: string;
}

export interface GlossaryFile {
  terms: GlossaryTerm[];
  /** A hash of the file as it was read: a save says which one it started from. */
  rev: string;
  /** Per term id, the posts and lessons that mark it by hand with `[[...]]`. */
  used: Record<string, string[]>;
}

const FILE = 'src/content/glossary.yaml';
/** Also the anchor on /glossary/ and the name inside `[[...]]`, so it stays plain. */
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEADER = `# ศัพท์ที่ชี้แล้วเห็นความหมายในทุกหน้า และรวมอยู่ที่ /glossary/
# id: ใช้ใน [[id]] · term: ชื่อที่โชว์ · aliases: คำอื่นที่หมายถึงสิ่งเดียวกัน
# short: ความหมายสั้น ๆ ใช้ \`code\` และ [ลิงก์](/...) ได้ · link: บทที่อธิบายละเอียด
`;

const revOf = (text: string) => createHash('sha1').update(text).digest('hex');
/**
 * Two names that src/lib/markdown/glossary.ts finds by the same text: it reads any case, and a
 * space, hyphen or underscore between words alike. (`userspace` is still not `user space`.)
 */
const nameKey = (name: string) => name.trim().replace(/[\s_-]+/g, ' ').toLowerCase();
const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** The comment lines the file starts with; what explains the file to whoever opens it by hand. */
const headerOf = (source: string) => /^(?:#.*\r?\n)+/.exec(source)?.[0].replace(/\r\n/g, '\n') ?? HEADER;

function parse(source: string): GlossaryTerm[] {
  const doc = parseDocument(source, { merge: true });
  const [failure] = doc.errors;
  if (failure) {
    throw new HttpError(422, `glossary.yaml อ่านไม่ได้ (บรรทัด ${failure.linePos?.[0].line ?? '?'}): ${failure.message.split('\n')[0]} แก้ไฟล์ให้อ่านได้ก่อน`);
  }
  const list: unknown = doc.toJS() ?? [];
  if (!Array.isArray(list)) throw new HttpError(422, 'glossary.yaml ต้องเป็นรายการที่แต่ละข้อขึ้นต้นด้วย - id:');
  return list.map((item: Record<string, unknown> | null) => ({
    id: text(item?.id),
    term: text(item?.term),
    aliases: Array.isArray(item?.aliases) ? item.aliases.map(text).filter(Boolean) : [],
    short: text(item?.short),
    ...(text(item?.link) && { link: text(item?.link) }),
  }));
}

/** Which files name each term inside `[[...]]`, by its id or by any of its names. */
async function usage(root: string, terms: GlossaryTerm[]) {
  const byName = new Map<string, string>();
  for (const term of terms) for (const name of [term.id, term.term, ...term.aliases]) byName.set(nameKey(name), term.id);
  const used: Record<string, string[]> = {};
  const link = new RegExp(TERM_LINK, 'g');
  for (const abs of await listMarkdown(path.join(root, 'src/content'))) {
    const found = new Set<string>();
    for (const match of (await fs.readFile(abs, 'utf8')).matchAll(link)) {
      const id = byName.get(nameKey(match[1]));
      if (id) found.add(id);
    }
    for (const id of found) (used[id] ??= []).push(toPosix(path.relative(root, abs)));
  }
  return used;
}

export async function readGlossary(root: string): Promise<GlossaryFile> {
  const source = await fs.readFile(path.join(root, FILE), 'utf8').catch(() => '');
  const terms = parse(source);
  return { terms, rev: revOf(source), used: await usage(root, terms) };
}

/** What the editor sent, as the file will hold it; the first thing wrong with it is the error. */
async function checked(root: string, input: unknown): Promise<GlossaryTerm[]> {
  if (!Array.isArray(input)) throw new HttpError(400, 'missing terms');
  const { linkProblem } = createChecker(root);
  const rows = input as (Record<string, unknown> | null)[];
  const ids = new Set<string>();
  for (const raw of rows) {
    const id = text(raw?.id);
    if (!id) continue;
    const label = text(raw?.term) || id;
    if (!ID.test(id)) throw new HttpError(400, `${label}: id "${id}" ใช้ได้เฉพาะ a-z, 0-9 และ - เช่น stack-canary`);
    if (ids.has(id)) throw new HttpError(400, `id "${id}" ซ้ำ`);
    ids.add(id);
  }
  /** An id for a term that came without one: from its name, or from an alias when the name is all Thai. */
  const newId = (term: string, aliases: string[]) => {
    const base = [term, ...aliases].map(slug).find(Boolean) ?? 'term';
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return id;
  };

  const names = new Map<string, string>();
  const terms: GlossaryTerm[] = [];
  for (const raw of rows) {
    const term = text(raw?.term);
    const label = term || text(raw?.id) || 'คำที่ยังไม่มีชื่อ';
    if (!term) throw new HttpError(400, `${label}: ต้องมีคำศัพท์`);

    const seen = new Set([nameKey(term)]);
    const aliases = (Array.isArray(raw?.aliases) ? raw.aliases.map(text) : []).filter((alias) => {
      if (!alias || seen.has(nameKey(alias))) return false;
      seen.add(nameKey(alias));
      return true;
    });
    // One name for two terms: the page would explain it with whichever comes last in the file.
    for (const name of seen) {
      const other = names.get(name);
      if (other) throw new HttpError(400, `"${name}" เป็นชื่อของทั้ง ${other} และ ${label} ให้เหลือที่เดียว`);
      names.set(name, label);
    }

    const short = text(raw?.short);
    if (!short) throw new HttpError(400, `${label}: ต้องมีความหมาย`);
    const link = text(raw?.link);
    const item: GlossaryTerm = { id: text(raw?.id) || newId(term, aliases), term, aliases, short, ...(link && { link }) };
    const { id: _id, ...data } = item;
    const invalid = glossarySchema.safeParse(data).error?.issues[0];
    if (invalid) throw new HttpError(400, `${label}: ${invalid.path.join('.')} ${invalid.message}`);
    const broken = link && (await linkProblem(link));
    if (broken) throw new HttpError(400, `${label}: ลิงก์ ${link} ${broken}`);
    terms.push(item);
  }
  // The file is kept in the order of its ids, wherever the editor added the new ones.
  return terms.sort((a, b) => a.id.localeCompare(b.id));
}

export async function writeGlossary(root: string, input: { terms?: unknown; rev?: unknown }): Promise<GlossaryFile> {
  const terms = await checked(root, input.terms);
  const file = path.join(root, FILE);
  await withLock([file], async () => {
    const before = await fs.readFile(file, 'utf8').catch(() => '');
    if (revOf(before) !== input.rev) {
      throw new HttpError(409, 'glossary.yaml ถูกแก้จากที่อื่นหลังจากเปิดหน้านี้ โหลดหน้าใหม่ก่อนแล้วค่อยแก้อีกครั้ง');
    }
    // Keys in the order the file has always had them; a term without aliases has no such line.
    const doc = new Document(
      terms.map(({ id, term, aliases, short, link }) => ({ id, term, ...(aliases.length > 0 && { aliases }), short, ...(link && { link }) })),
    );
    // `aliases: [BOF, stack overflow]` stays on one line.
    for (const item of isSeq(doc.contents) ? doc.contents.items : []) {
      const aliases = isMap(item) ? item.get('aliases', true) : undefined;
      if (isSeq(aliases)) aliases.flow = true;
    }
    await writeAtomic(root, file, headerOf(before) + doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
  });
  return readGlossary(root);
}

import fs from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'astro/zod';
import { LineCounter, isNode, isSeq, parse as parseYaml, parseDocument } from 'yaml';
import { glossarySchema, lessonSchema, postSchema, sectionSchema } from '../../src/lib/schemas.ts';
import { markdownLinks } from '../../src/lib/summary.ts';
import { CONTENT, describe, parseEntry, sectionOf, type Frontmatter, type Kind, type Parsed } from './entries.ts';
import { listMarkdown } from './files.ts';

/** `error`: the build fails or a published page is broken. `warning`: wrong, but not on the site yet. */
export interface Problem {
  level: 'error' | 'warning';
  message: string;
  /** In the text the editor shows: the body, or the whole file when its frontmatter is broken. */
  line?: number;
  /** Dotted frontmatter path, `downloads.0.url`. */
  field?: string;
}

export interface LinkIssue {
  /** Offset and length of the whole `[text](target)` in the body, for jumping to it. */
  index: number;
  length: number;
  line: number;
  target: string;
  message: string;
}

export interface FileProblems {
  path: string;
  /** `data` is a YAML file of src/content, which the entry editor cannot open. */
  kind: Kind | 'data';
  title: string;
  problems: Problem[];
}

const FENCE = /^((?:> ?)* {0,3})(`{3,}|~{3,})([^\n]*)\n[\s\S]*?^(?:> ?)* {0,3}\2[^\n]*$/gm;
/** `file: /downloads/bof1.zip` in a challenge block, maybe inside a callout. */
const FILE_LINE = /^((?:[ \t]*>)*[ \t]*file[ \t]*:[ \t]*)(\S.*?)[ \t]*$/i;
const PAGE = /^\/(blog|pwnbook)\/(.+?)\/?$/;

const TYPES: Record<string, string | undefined> = {
  string: 'ข้อความ',
  number: 'ตัวเลข',
  boolean: 'true หรือ false',
  date: 'วันที่ เช่น 2026-01-31',
  array: 'รายการ',
  object: 'กลุ่มของ ชื่อ: ค่า',
};

/** What a schema refuses in `data`, said the way the form names its fields. */
function schemaProblems(schema: z.ZodType, data: unknown) {
  const result = schema.safeParse(data);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const field = issue.path.join('.');
    const value = issue.path.reduce<unknown>((at, key) => (at as Record<PropertyKey, unknown> | undefined)?.[key], data);
    let message = `${field}: ${issue.message}`;
    if (value === undefined || value === null || value === '') message = `ต้องมี ${field}`;
    else if (issue.code === 'invalid_type') message = `${field} ต้องเป็น${TYPES[issue.expected] ?? ` ${issue.expected}`}`;
    else if (issue.code === 'invalid_format' && issue.format === 'url') message = `${field} ต้องเป็น URL เต็ม เช่น https://example.com`;
    return { field, message };
  });
}

/**
 * Checks for one request. What it reads from disk (folder listings, the pages links point at,
 * the section list) is read once, so checking every file of the site stays cheap.
 */
export function createChecker(root: string) {
  const folders = new Map<string, Promise<{ exact: Set<string>; folded: Map<string, string> }>>();
  const names = (dir: string) => {
    let listing = folders.get(dir);
    if (!listing) {
      listing = fs
        .readdir(dir)
        .catch(() => [] as string[])
        .then((list) => ({ exact: new Set(list), folded: new Map(list.map((name) => [name.toLowerCase(), name])) }));
      folders.set(dir, listing);
    }
    return listing;
  };

  /**
   * How `rel` is spelled on disk under `base`, or undefined when nothing is there. Windows and
   * macOS open `Foo.png` for `/images/foo.png`; the published site does not.
   */
  async function spelling(base: string, rel: string) {
    const real: string[] = [];
    for (const part of rel.split('/')) {
      const { exact, folded } = await names(path.join(base, ...real));
      const name = exact.has(part) ? part : folded.get(part.toLowerCase());
      if (name === undefined) return undefined;
      real.push(name);
    }
    return real.join('/');
  }

  let listed: Promise<Set<unknown>> | undefined;
  const sections = () =>
    (listed ??= fs.readFile(path.join(root, 'src/content/sections.yaml'), 'utf8').then(
      (text) => new Set(((parseYaml(text) ?? []) as { id?: unknown }[]).map((section) => section?.id)),
      () => new Set(),
    ));

  /** Why an entry that exists is still not a page of the published site. */
  async function unbuilt(kind: Kind, id: string, frontmatter: Frontmatter) {
    if (frontmatter.draft === true) return 'ยังเป็น draft จะไม่ขึ้นเว็บ';
    if (kind === 'lesson' && !(await sections()).has(sectionOf(id))) return 'อยู่ใน section ที่ไม่มีใน sections.yaml จะไม่ขึ้นเว็บ';
    return undefined;
  }

  const pages = new Map<string, Promise<string | undefined>>();
  const pageProblem = (kind: Kind, id: string) => {
    const key = `${kind}:${id}`;
    let problem = pages.get(key);
    if (!problem) {
      problem = (async () => {
        const base = path.join(root, CONTENT[kind]);
        const real = await spelling(base, `${id}.md`);
        if (real === undefined) return 'ไม่มีหน้านี้ในเว็บ';
        if (real !== `${id}.md`) return `ตัวพิมพ์เล็กใหญ่ไม่ตรง หน้านี้คือ ${describe(root, path.join(base, real)).url}`;
        const reason = await unbuilt(kind, id, parseEntry(await fs.readFile(path.join(base, real), 'utf8')).frontmatter);
        return reason && `หน้านี้${reason}`;
      })();
      pages.set(key, problem);
    }
    return problem;
  };

  /** What is wrong with where a link or image points, if anything: no scheme, missing file, missing page. */
  async function linkProblem(target: string): Promise<string | undefined> {
    if (!target) return 'ลิงก์ว่าง ยังไม่ได้ใส่ที่อยู่';
    if (/^(?:https?:\/\/|mailto:|tel:|#)/.test(target)) return undefined;
    if (!target.startsWith('/')) {
      return /^["']/.test(target)
        ? 'ที่อยู่ลิงก์มีเครื่องหมายคำพูดครอบ ลบออก'
        : 'ไม่ได้ขึ้นต้นด้วย https:// จะกลายเป็นลิงก์ภายในเว็บและเปิดไม่ได้';
    }
    let pathname = target.replace(/[?#].*$/, '');
    try {
      pathname = decodeURI(pathname);
    } catch {
      return 'ที่อยู่ลิงก์เข้ารหัสไม่ถูกต้อง';
    }
    if (/^\/(?:images|downloads)\//.test(pathname)) {
      const real = await spelling(path.join(root, 'public'), pathname.slice(1));
      if (real === undefined) return 'ไม่พบไฟล์นี้ใน public';
      return real === pathname.slice(1) ? undefined : `ตัวพิมพ์เล็กใหญ่ไม่ตรง ไฟล์นี้คือ /${real}`;
    }
    const page = PAGE.exec(pathname);
    return page ? pageProblem(page[1] === 'blog' ? 'post' : 'lesson', page[2]) : undefined;
  }

  /** Links, images and challenge files in a body that will not work once published. */
  async function bodyIssues(body: string): Promise<LinkIssue[]> {
    // Blank out code (same length, so offsets hold): examples of Markdown are not links.
    const blank = (s: string) => s.replace(/[^\n]/g, ' ');
    const targets: { index: number; length: number; target: string }[] = [];
    const text = body
      .replace(FENCE, (block: string, _quote: string, _marker: string, info: string, offset: number) => {
        // A challenge block is code to Markdown, but its `file:` lines become download links.
        if (info.trim().split(/[\s{]/)[0].toLowerCase() === 'challenge') {
          let at = offset;
          for (const line of block.split('\n')) {
            const file = FILE_LINE.exec(line);
            if (file) targets.push({ index: at + file[1].length, length: file[2].length, target: file[2] });
            at += line.length + 1;
          }
        }
        return blank(block);
      })
      .replace(/`[^`\n]*`/g, blank);
    for (const link of markdownLinks(text)) {
      // An image's title is its caption, which may hold links of its own.
      targets.push(link, ...(link.image && link.title ? markdownLinks(link.title, link.titleIndex) : []));
    }
    const issues: LinkIssue[] = [];
    for (const { index, length, target } of targets.sort((a, b) => a.index - b.index)) {
      const message = await linkProblem(target);
      if (message) issues.push({ index, length, line: text.slice(0, index).split('\n').length, target, message });
    }
    return issues;
  }

  /**
   * Everything wrong with one entry. Frontmatter the build cannot read or the schema refuses is
   * an error even in a draft: the build loads every file. Links only matter once the entry is built.
   * `withBody` leaves the body's links out for callers that show `bodyIssues` beside this.
   */
  async function entryProblems(entry: { kind: Kind; id: string }, parsed: Parsed, withBody: boolean): Promise<Problem[]> {
    if (parsed.error) return [{ level: 'error', ...parsed.error }];
    const { frontmatter } = parsed;
    const problems: Problem[] = schemaProblems(entry.kind === 'post' ? postSchema : lessonSchema, frontmatter).map(
      (problem) => ({ level: 'error', ...problem }),
    );
    const reason = await unbuilt(entry.kind, entry.id, frontmatter);
    if (reason && frontmatter.draft !== true) problems.push({ level: 'warning', message: `บทนี้${reason}` });
    const level = reason ? 'warning' : 'error';

    const urls: [field: string, url: unknown][] = [['cover', frontmatter.cover]];
    if (Array.isArray(frontmatter.downloads)) {
      frontmatter.downloads.forEach((item: { url?: unknown } | null, i) => urls.push([`downloads.${i}.url`, item?.url]));
    }
    for (const [field, url] of urls) {
      const message = typeof url === 'string' && url ? await linkProblem(url) : undefined;
      if (message) problems.push({ level, field, message: `${field}: ${message}` });
    }
    if (withBody) {
      for (const issue of await bodyIssues(parsed.body)) {
        problems.push({ level, line: issue.line, message: `${issue.target || 'ลิงก์'}: ${issue.message}` });
      }
    }
    return problems;
  }

  /** A YAML list of `- id: …` items, as Astro's `file()` loader reads it. */
  async function dataProblems(rel: string, schema: z.ZodType): Promise<Problem[]> {
    const text = await fs.readFile(path.join(root, rel), 'utf8').catch(() => undefined);
    if (text === undefined) return [{ level: 'error', message: 'ไม่มีไฟล์นี้' }];
    const lines = new LineCounter();
    const doc = parseDocument(text, { lineCounter: lines, merge: true });
    const [failure] = doc.errors;
    if (failure) return [{ level: 'error', message: `YAML อ่านไม่ได้: ${failure.message.split('\n')[0]}`, line: failure.linePos?.[0].line }];
    if (!isSeq(doc.contents)) return [{ level: 'error', message: 'ต้องเป็นรายการที่แต่ละข้อขึ้นต้นด้วย - id:' }];
    const problems: Problem[] = [];
    for (const node of doc.contents.items) {
      const item = (isNode(node) ? node.toJS(doc) : node) as { id?: unknown; link?: unknown } | null;
      const line = isNode(node) && node.range ? lines.linePos(node.range[0]).line : undefined;
      if (typeof item?.id !== 'string' || !item.id) {
        problems.push({ level: 'error', line, message: 'ต้องมี id' });
        continue;
      }
      for (const { message } of schemaProblems(schema, item)) problems.push({ level: 'error', line, message: `${item.id}: ${message}` });
      const broken = typeof item.link === 'string' ? await linkProblem(item.link) : undefined;
      if (broken) problems.push({ level: 'error', line, message: `${item.id}: link ${broken}` });
    }
    return problems;
  }

  return { bodyIssues, entryProblems, dataProblems, linkProblem };
}

/** Every file of the site that has something wrong with it. */
export async function siteProblems(root: string): Promise<FileProblems[]> {
  const checker = createChecker(root);
  const files = (await Promise.all([CONTENT.post, CONTENT.lesson].map((dir) => listMarkdown(path.join(root, dir))))).flat();
  const entries = files.map(async (abs): Promise<FileProblems> => {
    const entry = describe(root, abs);
    const parsed = parseEntry(await fs.readFile(abs, 'utf8'));
    const { title } = parsed.frontmatter;
    return {
      path: entry.path,
      kind: entry.kind,
      title: typeof title === 'string' && title ? title : path.basename(abs),
      problems: await checker.entryProblems(entry, parsed, true),
    };
  });
  const data = (
    [
      ['src/content/sections.yaml', sectionSchema],
      ['src/content/glossary.yaml', glossarySchema],
    ] as const
  ).map(async ([rel, schema]): Promise<FileProblems> => ({
    path: rel,
    kind: 'data',
    title: path.basename(rel),
    problems: await checker.dataProblems(rel, schema),
  }));
  return (await Promise.all([...entries, ...data])).filter((file) => file.problems.length > 0);
}

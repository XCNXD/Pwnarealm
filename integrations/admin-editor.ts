import type { AstroIntegration } from 'astro';
import type { MarkdownRenderer } from 'astro/markdown';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

const run = promisify(execFile);

type RenderMarkdown = (body: string, frontmatter: Record<string, unknown>, fileURL: URL) => Promise<{ code: string }>;

/**
 * Local writing tool. Only wired up for `astro dev`: injects the /admin page and a
 * small file API under /__admin/api that reads/writes Markdown in src/content and
 * stores uploads in public/. Nothing of this exists in the static build.
 */
export default function adminEditor(): AstroIntegration {
  let root = '';
  let render: RenderMarkdown;
  return {
    name: 'pwnarealm-admin-editor',
    hooks: {
      'astro:config:setup': ({ command, config, injectRoute }) => {
        root = fileURLToPath(config.root);
        if (command === 'dev') {
          injectRoute({ pattern: '/admin', entrypoint: './src/admin/AdminPage.astro', prerender: true });
        }
      },
      // Same renderer the content collections use, so the live preview matches the page.
      'astro:config:done': ({ config: { markdown, image } }) => {
        let renderer: Promise<MarkdownRenderer> | undefined;
        render = async (body, frontmatter, fileURL) => {
          renderer ??= markdown.processor.createRenderer({
            image,
            syntaxHighlight: markdown.syntaxHighlight,
            shikiConfig: markdown.shikiConfig,
            gfm: markdown.gfm,
            smartypants: markdown.smartypants,
          });
          return (await renderer).render(body, { frontmatter, fileURL });
        };
      },
      'astro:server:setup': ({ server, logger }) => {
        server.middlewares.use('/__admin/api', (req, res) => {
          handle(root, render, req, res).catch((err: Error) => {
            logger.error(err.stack ?? String(err));
            send(res, 500, { error: err.message });
          });
        });
        logger.info('Editor ready at /admin');
      },
    },
  };
}

type Kind = 'post' | 'lesson';
const CONTENT = { post: 'src/content/posts', lesson: 'src/content/pwnbook' } as const;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SECTION = /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
/** Upload folder under public/images or public/downloads: lowercase path segments, so no `..`. */
const MEDIA_DIR = /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const readJson = async <T>(req: IncomingMessage) => JSON.parse((await readBody(req)).toString('utf8')) as T;

/** Resolve a repo-relative Markdown path and refuse anything outside src/content. */
function contentFile(root: string, rel: string | null) {
  if (!rel) throw new HttpError(400, 'missing path');
  const abs = path.resolve(root, rel);
  const base = path.resolve(root, 'src/content') + path.sep;
  if (!abs.startsWith(base) || !abs.endsWith('.md')) throw new HttpError(400, `not a content file: ${rel}`);
  return abs;
}

const toPosix = (p: string) => p.split(path.sep).join('/');

function describe(root: string, abs: string) {
  const rel = toPosix(path.relative(root, abs));
  const kind: Kind = rel.startsWith(CONTENT.post + '/') ? 'post' : 'lesson';
  const id = rel.slice(CONTENT[kind].length + 1, -'.md'.length);
  return { path: rel, kind, id, url: kind === 'post' ? `/blog/${id}/` : `/pwnbook/${id}/` };
}

function splitFrontmatter(source: string) {
  const match = FRONTMATTER.exec(source);
  if (!match) return { frontmatter: {} as Record<string, unknown>, body: source };
  return {
    frontmatter: (parseYaml(match[1]) ?? {}) as Record<string, unknown>,
    body: source.slice(match[0].length).replace(/^\r?\n/, ''),
  };
}

async function listMarkdown(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => path.join(e.parentPath, e.name));
}

/** "Screenshot 2026-01-01 at 10.00.png" -> "screenshot-2026-01-01-at-10-00.png" */
function safeFileName(name: string) {
  const ext = path.extname(name).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const stem = path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${stem || 'file'}${ext}`;
}

async function uniquePath(dir: string, name: string) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 0; ; i++) {
    const candidate = path.join(dir, i ? `${stem}-${i}${ext}` : name);
    if (!(await exists(candidate))) return candidate;
  }
}

async function git(root: string, ...args: string[]) {
  try {
    const { stdout, stderr } = await run('git', args, { cwd: root, maxBuffer: 10 * 1024 * 1024 });
    return `${stdout}${stderr}`.trim();
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message: string };
    throw new HttpError(500, `git ${args[0]} failed:\n${e.stdout ?? ''}${e.stderr ?? e.message}`.trim());
  }
}

const PUBLISH_PATHS = ['src/content', 'src/settings.json', 'public/images', 'public/downloads'];
const MEDIA_DIRS = ['public/images', 'public/downloads'];

const writeEntry = (abs: string, frontmatter: Record<string, unknown>, body: string, flag?: 'wx') =>
  fs.writeFile(
    abs,
    `---\n${stringifyYaml(frontmatter, { lineWidth: 0 }).trimEnd()}\n---\n\n${body.replace(/^\n+/, '')}`,
    { encoding: 'utf8', flag },
  );

async function listFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}

/** Resolve a public URL like /images/x.png to its file and refuse anything outside the media folders. */
function mediaFile(root: string, url: string | null) {
  if (!url) throw new HttpError(400, 'missing url');
  const abs = path.resolve(root, 'public', '.' + url);
  const ok = MEDIA_DIRS.some((dir) => abs.startsWith(path.resolve(root, dir) + path.sep));
  if (!ok) throw new HttpError(400, `not a media file: ${url}`);
  return abs;
}

const exists = (file: string) =>
  fs.access(file).then(
    () => true,
    () => false,
  );

interface LinkIssue {
  /** Offset and length of the whole `[text](target)` in the body, for jumping to it. */
  index: number;
  length: number;
  line: number;
  target: string;
  message: string;
}

/** Links and images that will not work once published: no scheme, missing file, missing page. */
async function checkLinks(root: string, body: string): Promise<LinkIssue[]> {
  // Blank out code (same length, so offsets hold): examples of Markdown are not links.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  const text = body
    .replace(/^(?:> ?)* {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:> ?)* {0,3}\1[^\n]*$/gm, blank)
    .replace(/`[^`\n]*`/g, blank);
  const issues: LinkIssue[] = [];
  for (const match of text.matchAll(/!?\[[^\]\n]*\]\(([^)\n]*)\)/g)) {
    // Drop an image caption or link title, and the optional <angle brackets>.
    const target = match[1]
      .trim()
      .replace(/\s+(?:"[^"]*"|'[^']*')$/, '')
      .replace(/^<(.*)>$/, '$1');
    const message = await linkProblem(root, target);
    if (!message) continue;
    issues.push({
      index: match.index,
      length: match[0].length,
      line: text.slice(0, match.index).split('\n').length,
      target,
      message,
    });
  }
  return issues;
}

async function linkProblem(root: string, target: string): Promise<string | undefined> {
  if (!target) return 'ลิงก์ว่าง ยังไม่ได้ใส่ที่อยู่';
  if (/^(?:https?:\/\/|mailto:|tel:|#)/.test(target)) return;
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
    return (await exists(path.join(root, 'public', pathname))) ? undefined : 'ไม่พบไฟล์นี้ใน public';
  }
  const page = /^\/(blog|pwnbook)\/(.+?)\/?$/.exec(pathname);
  if (page) {
    const file = path.join(root, page[1] === 'blog' ? CONTENT.post : CONTENT.lesson, `${page[2]}.md`);
    return (await exists(file)) ? undefined : 'ไม่มีหน้านี้ในเว็บ';
  }
}

async function handle(root: string, render: RenderMarkdown, req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = `${req.method} ${url.pathname}`;

  try {
    switch (route) {
      case 'GET /entries': {
        const files = [
          ...(await listMarkdown(path.join(root, CONTENT.post))),
          ...(await listMarkdown(path.join(root, CONTENT.lesson))),
        ];
        const entries = await Promise.all(
          files.map(async (abs) => {
            const { frontmatter } = splitFrontmatter(await fs.readFile(abs, 'utf8'));
            return { ...describe(root, abs), frontmatter };
          }),
        );
        const sections = parseYaml(await fs.readFile(path.join(root, 'src/content/sections.yaml'), 'utf8')) ?? [];
        return send(res, 200, { entries, sections });
      }

      case 'GET /entry': {
        const abs = contentFile(root, url.searchParams.get('path'));
        const { frontmatter, body } = splitFrontmatter(await fs.readFile(abs, 'utf8'));
        return send(res, 200, { ...describe(root, abs), frontmatter, body });
      }

      case 'PUT /entry': {
        const input = await readJson<{ path: string; frontmatter: Record<string, unknown>; body: string }>(req);
        const abs = contentFile(root, input.path);
        await fs.access(abs).catch(() => {
          throw new HttpError(404, `${input.path} no longer exists`);
        });
        await writeEntry(abs, input.frontmatter, input.body);
        return send(res, 200, { ok: true, savedAt: Date.now() });
      }

      case 'POST /render': {
        const input = await readJson<{ path: string; frontmatter: Record<string, unknown>; body: string }>(req);
        const { code } = await render(input.body, input.frontmatter, pathToFileURL(contentFile(root, input.path)));
        return send(res, 200, { html: code });
      }

      case 'POST /check': {
        const input = await readJson<{ body: string }>(req);
        return send(res, 200, { issues: await checkLinks(root, input.body) });
      }

      case 'POST /entry': {
        const input = await readJson<{ kind: Kind; slug: string; title: string; section?: string }>(req);
        if (!SLUG.test(input.slug)) throw new HttpError(400, 'slug ใช้ได้เฉพาะ a-z, 0-9 และ - เช่น ret2libc-basics');
        if (!input.title?.trim()) throw new HttpError(400, 'ต้องมีชื่อเรื่อง');
        let rel: string;
        let frontmatter: Record<string, unknown>;
        if (input.kind === 'lesson') {
          if (!input.section || !SECTION.test(input.section)) throw new HttpError(400, 'เลือก section ก่อน');
          rel = `${CONTENT.lesson}/${input.section}/${input.slug}.md`;
          const siblings = await listMarkdown(path.join(root, CONTENT.lesson, input.section));
          const orders = await Promise.all(
            siblings.map(async (f) => Number(splitFrontmatter(await fs.readFile(f, 'utf8')).frontmatter.order) || 0),
          );
          frontmatter = { title: input.title.trim(), description: '', order: Math.max(0, ...orders) + 10, draft: true };
        } else {
          rel = `${CONTENT.post}/${input.slug}.md`;
          const now = new Date();
          frontmatter = {
            title: input.title.trim(),
            // Local calendar date; toISOString() would give yesterday in UTC+7 mornings.
            date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
            description: '',
            category: 'Writeup',
            tags: [],
            draft: true,
          };
        }
        const abs = contentFile(root, rel);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await writeEntry(abs, frontmatter, 'เริ่มเขียนตรงนี้ได้เลย ✍️\n', 'wx').catch((err: NodeJS.ErrnoException) => {
          throw err.code === 'EEXIST' ? new HttpError(409, `${rel} มีอยู่แล้ว`) : err;
        });
        return send(res, 201, describe(root, abs));
      }

      // Rename the slug and/or move a lesson to another section. Image URLs are absolute, so they keep working.
      case 'POST /move': {
        const input = await readJson<{ path: string; slug?: string; section?: string }>(req);
        const abs = contentFile(root, input.path);
        const from = describe(root, abs);
        const slug = input.slug ?? path.basename(abs, '.md');
        if (!SLUG.test(slug)) throw new HttpError(400, 'slug ใช้ได้เฉพาะ a-z, 0-9 และ -');
        let rel = `${CONTENT.post}/${slug}.md`;
        if (from.kind === 'lesson') {
          const section = input.section ?? from.id.slice(0, from.id.lastIndexOf('/'));
          if (!SECTION.test(section)) throw new HttpError(400, 'section ไม่ถูกต้อง');
          rel = `${CONTENT.lesson}/${section}/${slug}.md`;
        }
        const target = contentFile(root, rel);
        if (target !== abs) {
          if (await exists(target)) throw new HttpError(409, `${rel} มีอยู่แล้ว`);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.rename(abs, target);
        }
        return send(res, 200, describe(root, target));
      }

      case 'POST /duplicate': {
        const input = await readJson<{ path: string }>(req);
        const abs = contentFile(root, input.path);
        const { frontmatter, body } = splitFrontmatter(await fs.readFile(abs, 'utf8'));
        const target = await uniquePath(path.dirname(abs), `${path.basename(abs, '.md')}-copy.md`);
        await writeEntry(target, { ...frontmatter, title: `${frontmatter.title ?? ''} (สำเนา)`, draft: true }, body, 'wx');
        return send(res, 201, describe(root, target));
      }

      // Drag-and-drop ordering: rewrite `order` as 10, 20, 30… in the given sequence (or drop it with clear).
      case 'POST /reorder': {
        const input = await readJson<{ paths: string[]; clear?: boolean }>(req);
        await Promise.all(
          input.paths.map(async (rel, i) => {
            const abs = contentFile(root, rel);
            const { frontmatter, body } = splitFrontmatter(await fs.readFile(abs, 'utf8'));
            const { order: _old, ...rest } = frontmatter;
            await writeEntry(abs, input.clear ? rest : { ...rest, order: (i + 1) * 10 }, body);
          }),
        );
        return send(res, 200, { ok: true });
      }

      case 'PUT /sections': {
        const { sections } = await readJson<{ sections: { id: string; title: string; description?: string }[] }>(req);
        const ids = new Set<string>();
        for (const s of sections) {
          if (!SECTION.test(s.id ?? '')) throw new HttpError(400, `id "${s.id}" ใช้ได้เฉพาะ a-z, 0-9, - และ / เช่น userland/heap-based`);
          if (!s.title?.trim()) throw new HttpError(400, `section ${s.id} ต้องมีชื่อ`);
          if (ids.has(s.id)) throw new HttpError(400, `id "${s.id}" ซ้ำ`);
          ids.add(s.id);
        }
        // A section that still holds lessons cannot be dropped: its lessons would vanish from the site.
        const lessons = await listMarkdown(path.join(root, CONTENT.lesson));
        const orphan = lessons.map((f) => describe(root, f).id).find((id) => !ids.has(id.slice(0, id.lastIndexOf('/'))));
        if (orphan) throw new HttpError(409, `ยังมีบทเรียนอยู่ใน section ที่จะลบ (${orphan}) ย้ายหรือลบบทเรียนก่อน`);
        const out = sections.map((s, i) => ({
          id: s.id,
          title: s.title.trim(),
          ...(s.description?.trim() ? { description: s.description.trim() } : {}),
          order: (i + 1) * 10,
        }));
        const header =
          '# Pwnbook sections. `id` = folder under src/content/pwnbook/.\n# Edit from /admin/ → Sections (drag to reorder).\n';
        await fs.writeFile(path.join(root, 'src/content/sections.yaml'), header + stringifyYaml(out, { lineWidth: 0 }), 'utf8');
        return send(res, 200, { sections: out });
      }

      case 'GET /settings':
        return send(res, 200, JSON.parse(await fs.readFile(path.join(root, 'src/settings.json'), 'utf8')));

      case 'PUT /settings': {
        const input = await readJson<Record<string, unknown>>(req);
        if (typeof input.title !== 'string' || !input.title.trim()) throw new HttpError(400, 'ต้องมีชื่อเว็บ');
        if (!Array.isArray(input.nav) || typeof input.author !== 'object') throw new HttpError(400, 'settings ไม่ครบ');
        await fs.writeFile(path.join(root, 'src/settings.json'), JSON.stringify(input, null, 2) + '\n', 'utf8');
        return send(res, 200, { ok: true });
      }

      case 'GET /media': {
        const publicDir = path.join(root, 'public');
        const files = (await Promise.all(MEDIA_DIRS.map((d) => listFiles(path.join(root, d))))).flat();
        // Where each file is referenced, so unused uploads are easy to spot.
        const sources = await Promise.all(
          [...(await listMarkdown(path.join(root, 'src/content'))), path.join(root, 'src/settings.json')].map(async (f) => ({
            path: toPosix(path.relative(root, f)),
            text: await fs.readFile(f, 'utf8'),
          })),
        );
        const media = await Promise.all(
          files.map(async (abs) => {
            const url = '/' + toPosix(path.relative(publicDir, abs));
            const stat = await fs.stat(abs);
            return {
              url,
              size: stat.size,
              modified: stat.mtimeMs,
              usedBy: sources.filter((s) => s.text.includes(url)).map((s) => s.path),
            };
          }),
        );
        return send(res, 200, { media: media.sort((a, b) => b.modified - a.modified) });
      }

      case 'DELETE /media': {
        await fs.rm(mediaFile(root, url.searchParams.get('url')));
        return send(res, 200, { ok: true });
      }

      case 'DELETE /entry': {
        const abs = contentFile(root, url.searchParams.get('path'));
        await fs.rm(abs);
        return send(res, 200, { ok: true });
      }

      case 'POST /upload': {
        const base = url.searchParams.get('kind') === 'image' ? 'public/images' : 'public/downloads';
        const dir = url.searchParams.get('dir') ?? '';
        if (!MEDIA_DIR.test(dir)) {
          throw new HttpError(400, 'โฟลเดอร์ใช้ได้เฉพาะ a-z, 0-9, -, _ และ / เช่น pwnbook/kernel/intro');
        }
        const name = safeFileName(url.searchParams.get('name') ?? 'file');
        const publicDir = path.join(root, base, dir);
        await fs.mkdir(publicDir, { recursive: true });
        const target = await uniquePath(publicDir, name);
        const data = await readBody(req);
        if (data.length === 0) throw new HttpError(400, 'empty upload');
        await fs.writeFile(target, data);
        return send(res, 201, {
          url: '/' + toPosix(path.relative(path.join(root, 'public'), target)),
          name: path.basename(target),
          size: data.length,
        });
      }

      case 'GET /git': {
        const [branch, status] = await Promise.all([
          git(root, 'rev-parse', '--abbrev-ref', 'HEAD'),
          git(root, '-c', 'core.quotepath=false', 'status', '--porcelain', '--untracked-files=all', '--', ...PUBLISH_PATHS),
        ]);
        // git() trims the output, so the first line may have lost its leading status column: parse loosely.
        const changes = status
          .split('\n')
          .filter(Boolean)
          .map((line) => /^\s*(\S+)\s+(.*)$/.exec(line)!)
          .map(([, code, file]) => ({ code, path: file }));
        return send(res, 200, { branch, changes });
      }

      case 'POST /publish': {
        const { message } = await readJson<{ message: string }>(req);
        if (!message?.trim()) throw new HttpError(400, 'ต้องมีข้อความ commit');
        const log: string[] = [];
        log.push(await git(root, 'add', '--all', '--', ...PUBLISH_PATHS));
        const staged = await git(root, 'diff', '--cached', '--name-only');
        if (!staged) throw new HttpError(400, 'ไม่มีอะไรเปลี่ยนแปลง');
        log.push(await git(root, 'commit', '-m', message.trim()));
        log.push(await git(root, 'push'));
        return send(res, 200, { ok: true, log: log.filter(Boolean).join('\n') });
      }

      default:
        throw new HttpError(404, `no route ${route}`);
    }
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    throw err;
  }
}

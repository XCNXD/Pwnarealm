import type { AstroIntegration } from 'astro';
import type { MarkdownRenderer } from 'astro/markdown';
import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { createChecker, siteProblems } from './admin/check.ts';
import { readGlossary, writeGlossary } from './admin/glossary.ts';
import {
  CONTENT,
  SECTION,
  SLUG,
  contentFile,
  describe,
  mediaFile,
  parseEntry,
  readEntry,
  revOf,
  sectionOf,
  serialize,
  type Frontmatter,
  type Kind,
} from './admin/entries.ts';
import {
  MEDIA_DIRS,
  exists,
  existsExact,
  listFiles,
  listMarkdown,
  listTrash,
  moveFile,
  restore,
  toPosix,
  trash,
  withLock,
  writeAtomic,
} from './admin/files.ts';
import { committed, gitDiff, gitStatus, publish } from './admin/git.ts';
import { HttpError, readBody, readJson, refusal, send } from './admin/http.ts';
import { ENTRY_URL, inboundLinks, rewriteLinks, updateRedirects } from './admin/redirects.ts';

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

/** Upload folder under public/images or public/downloads: lowercase path segments, so no `..`. */
const MEDIA_DIR = /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/;
/** Cloudflare refuses a deploy that holds a single file larger than this. */
const UPLOAD_LIMIT = 25 * 1024 * 1024;
/** Served from our own origin as a page that can run script, so never taken as an upload. */
const ACTIVE_TYPES = ['.html', '.htm', '.xhtml', '.xht', '.shtml', '.xml', '.xsl', '.xslt'];

/**
 * "Screenshot 2026-01-01 at 10.00.png" -> "screenshot-2026-01-01-at-10.00.png". Dots inside the
 * name stay: an exploit that opens `./libc.so.6` needs the download to be called that.
 */
function safeFileName(name: string) {
  const safe = name
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '');
  return safe || 'file';
}

/** A free name in `dir`. The counter goes before the first dot: `chall-1.tar.gz`. */
async function uniquePath(dir: string, name: string) {
  const dot = name.indexOf('.');
  const stem = dot === -1 ? name : name.slice(0, dot);
  for (let i = 0; ; i++) {
    const candidate = path.join(dir, i ? `${stem}-${i}${name.slice(stem.length)}` : name);
    if (!(await exists(candidate))) return candidate;
  }
}

async function handle(root: string, render: RenderMarkdown, req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = `${req.method} ${url.pathname}`;

  try {
    const refused = refusal(req);
    if (refused) throw new HttpError(403, refused);

    switch (route) {
      case 'GET /entries': {
        const files = [
          ...(await listMarkdown(path.join(root, CONTENT.post))),
          ...(await listMarkdown(path.join(root, CONTENT.lesson))),
        ];
        // A file whose frontmatter cannot be read is still listed, so it can be opened and fixed.
        const entries = await Promise.all(
          files.map(async (abs) => {
            const { frontmatter, error } = parseEntry(await fs.readFile(abs, 'utf8'));
            return { ...describe(root, abs), frontmatter, ...(error && { error: error.message }) };
          }),
        );
        const sections = parseYaml(await fs.readFile(path.join(root, 'src/content/sections.yaml'), 'utf8')) ?? [];
        return send(res, 200, { entries, sections });
      }

      case 'GET /entry': {
        const abs = contentFile(root, url.searchParams.get('path'));
        const { rev, text, frontmatter, body, error } = await readEntry(root, abs);
        return send(res, 200, {
          ...describe(root, abs),
          rev,
          ...(error ? { raw: text, error: error.message } : { frontmatter, body }),
        });
      }

      case 'PUT /entry': {
        const input = await readJson<{
          path: string;
          frontmatter?: Frontmatter;
          body?: string;
          /** The whole file, for one whose frontmatter is too broken for the form. */
          raw?: string;
          rev?: string;
          force?: boolean;
        }>(req);
        const abs = contentFile(root, input.path);
        const saved = await withLock([abs], async () => {
          const disk = await readEntry(root, abs);
          const changed = input.rev !== disk.rev;
          if (changed && !input.force) {
            if (typeof input.rev !== 'string') throw new HttpError(400, 'missing rev');
            throw new HttpError(409, 'ไฟล์นี้ถูกแก้จากที่อื่นหลังจากเปิด', { code: 'changed' });
          }
          const { raw, frontmatter, body } = input;
          let text: string;
          if (typeof raw === 'string') text = raw;
          else if (typeof frontmatter === 'object' && frontmatter !== null && typeof body === 'string') text = serialize(frontmatter, body, disk.doc);
          else throw new HttpError(400, 'ต้องมี frontmatter และ body หรือ raw');
          const parsed = parseEntry(text);
          if (parsed.text === disk.text) return { rev: disk.rev, parsed };
          // A forced save still keeps what it replaces.
          if (changed) await trash(root, abs, disk.bytes);
          await writeAtomic(root, abs, parsed.text);
          return { rev: revOf(parsed), parsed };
        });
        // The body's links are reported by /check while typing; here is what the form can be wrong about.
        const problems = await createChecker(root).entryProblems(describe(root, abs), saved.parsed, false);
        return send(res, 200, { ok: true, savedAt: Date.now(), rev: saved.rev, problems });
      }

      case 'POST /render': {
        const input = await readJson<{ path: string; frontmatter: Record<string, unknown>; body: string }>(req);
        const { code } = await render(input.body, input.frontmatter, pathToFileURL(contentFile(root, input.path)));
        return send(res, 200, { html: code });
      }

      case 'POST /check': {
        const input = await readJson<{ body: string }>(req);
        return send(res, 200, { issues: await createChecker(root).bodyIssues(String(input.body ?? '')) });
      }

      case 'GET /problems':
        return send(res, 200, { files: await siteProblems(root) });

      case 'POST /entry': {
        const input = await readJson<{ kind: Kind; slug: string; title: string; section?: string }>(req);
        if (!SLUG.test(input.slug)) throw new HttpError(400, 'slug ใช้ได้เฉพาะ a-z, 0-9 และ - เช่น ret2libc-basics');
        if (!input.title?.trim()) throw new HttpError(400, 'ต้องมีชื่อเรื่อง');
        let rel: string;
        let frontmatter: Record<string, unknown>;
        const now = new Date();
        // Local calendar date; toISOString() would give yesterday in UTC+7 mornings.
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        if (input.kind === 'lesson') {
          if (!input.section || !SECTION.test(input.section)) throw new HttpError(400, 'เลือก section ก่อน');
          rel = `${CONTENT.lesson}/${input.section}/${input.slug}.md`;
          const siblings = await listMarkdown(path.join(root, CONTENT.lesson, input.section));
          const orders = await Promise.all(
            siblings.map(async (f) => Number(parseEntry(await fs.readFile(f, 'utf8')).frontmatter.order) || 0),
          );
          frontmatter = { title: input.title.trim(), date: today, description: '', order: Math.max(0, ...orders) + 10, draft: true };
        } else {
          rel = `${CONTENT.post}/${input.slug}.md`;
          frontmatter = {
            title: input.title.trim(),
            date: today,
            description: '',
            category: 'Writeup',
            tags: [],
            draft: true,
          };
        }
        const abs = contentFile(root, rel);
        await withLock([abs], async () => {
          if (await exists(abs)) throw new HttpError(409, `${rel} มีอยู่แล้ว`);
          await writeAtomic(root, abs, serialize(frontmatter, 'เริ่มเขียนตรงนี้ได้เลย ✍️\n'));
        });
        await updateRedirects(root);
        return send(res, 201, describe(root, abs));
      }

      // Rename the slug and/or move a lesson to another section. Image URLs are absolute, so they keep working.
      case 'POST /move': {
        const input = await readJson<{ path: string; slug?: string; section?: string; rewriteLinks?: boolean }>(req);
        const abs = contentFile(root, input.path);
        const from = describe(root, abs);
        const slug = input.slug ?? path.basename(abs, '.md');
        if (!SLUG.test(slug)) throw new HttpError(400, 'slug ใช้ได้เฉพาะ a-z, 0-9 และ -');
        let rel = `${CONTENT.post}/${slug}.md`;
        if (from.kind === 'lesson') {
          const section = input.section ?? sectionOf(from.id);
          if (!SECTION.test(section)) throw new HttpError(400, 'section ไม่ถูกต้อง');
          rel = `${CONTENT.lesson}/${section}/${slug}.md`;
        }
        const target = contentFile(root, rel);
        if (target === abs) return send(res, 200, { ...from, redirected: false, inbound: [], rewritten: [] });
        await withLock([abs, target], async () => {
          if (!(await exists(abs))) throw new HttpError(404, `ไม่มีไฟล์ ${from.path} แล้ว`);
          // By its exact spelling, so `Intro.md` can become `intro.md` on a disk that ignores case.
          if (await existsExact(target)) throw new HttpError(409, `${rel} มีอยู่แล้ว`);
          await moveFile(abs, target);
        });
        const to = describe(root, target);
        // Only an address that was on the live site needs a redirect: the last commit has it and not as a draft.
        const head = await committed(root, from.path);
        const published = head !== undefined && parseEntry(head).frontmatter.draft !== true;
        const redirected = await updateRedirects(root, { from: from.url, to: to.url, published });
        const rewritten = input.rewriteLinks ? await rewriteLinks(root, from.url, to.url) : [];
        const inbound = input.rewriteLinks ? [] : await inboundLinks(root, from.url);
        return send(res, 200, { ...to, redirected, inbound, rewritten });
      }

      // Point the links other entries have to a moved entry at its new address.
      case 'POST /rewrite-links': {
        const input = await readJson<{ from: string; to: string }>(req);
        if (!ENTRY_URL.test(String(input.from)) || !ENTRY_URL.test(String(input.to))) {
          throw new HttpError(400, 'from และ to ต้องเป็นที่อยู่ของบทความ เช่น /blog/my-post/');
        }
        return send(res, 200, { rewritten: await rewriteLinks(root, input.from, input.to) });
      }

      case 'POST /duplicate': {
        const input = await readJson<{ path: string }>(req);
        const abs = contentFile(root, input.path);
        const { frontmatter, body, doc, error } = await readEntry(root, abs);
        if (error) throw new HttpError(409, error.message);
        const copy = serialize({ ...frontmatter, title: `${frontmatter.title ?? ''} (สำเนา)`, draft: true }, body, doc);
        const dir = path.dirname(abs);
        // The folder is locked while the name is picked, so two copies cannot pick the same one.
        const target = await withLock([dir], async () => {
          const free = await uniquePath(dir, `${path.basename(abs, '.md')}-copy.md`);
          await writeAtomic(root, free, copy);
          return free;
        });
        await updateRedirects(root);
        return send(res, 201, describe(root, target));
      }

      // Drag-and-drop ordering: rewrite `order` as 10, 20, 30… in the given sequence (or drop it with clear).
      case 'POST /reorder': {
        const input = await readJson<{ paths: string[]; clear?: boolean }>(req);
        if (!Array.isArray(input.paths)) throw new HttpError(400, 'missing paths');
        await Promise.all(
          input.paths.map((rel, i) => {
            const abs = contentFile(root, rel);
            return withLock([abs], async () => {
              const { frontmatter, body, doc, error } = await readEntry(root, abs);
              // Frontmatter that cannot be read cannot be given an order; the list shows that file as broken.
              if (error) return;
              const { order: _old, ...rest } = frontmatter;
              await writeAtomic(root, abs, serialize(input.clear ? rest : { ...rest, order: (i + 1) * 10 }, body, doc));
            });
          }),
        );
        return send(res, 200, { ok: true });
      }

      case 'PUT /sections': {
        const { sections } = await readJson<{ sections: { id: string; title: string; description?: string }[] }>(req);
        if (!Array.isArray(sections)) throw new HttpError(400, 'missing sections');
        const ids = new Set<string>();
        for (const s of sections) {
          if (!SECTION.test(s.id ?? '')) throw new HttpError(400, `id "${s.id}" ใช้ได้เฉพาะ a-z, 0-9, - และ / เช่น userland/heap-based`);
          if (!s.title?.trim()) throw new HttpError(400, `section ${s.id} ต้องมีชื่อ`);
          if (ids.has(s.id)) throw new HttpError(400, `id "${s.id}" ซ้ำ`);
          ids.add(s.id);
        }
        // A section that still holds lessons cannot be dropped: its lessons would vanish from the site.
        const lessons = await listMarkdown(path.join(root, CONTENT.lesson));
        const orphan = lessons.map((f) => describe(root, f).id).find((id) => !ids.has(sectionOf(id)));
        if (orphan) throw new HttpError(409, `ยังมีบทเรียนอยู่ใน section ที่จะลบ (${orphan}) ย้ายหรือลบบทเรียนก่อน`);
        const out = sections.map((s, i) => ({
          id: s.id,
          title: s.title.trim(),
          ...(s.description?.trim() ? { description: s.description.trim() } : {}),
          order: (i + 1) * 10,
        }));
        const header =
          '# Pwnbook sections. `id` = folder under src/content/pwnbook/.\n# Edit from /admin/ → Sections (drag to reorder).\n';
        const file = path.join(root, 'src/content/sections.yaml');
        await withLock([file], () => writeAtomic(root, file, header + stringifyYaml(out, { lineWidth: 0 })));
        return send(res, 200, { sections: out });
      }

      case 'GET /glossary':
        return send(res, 200, await readGlossary(root));

      case 'PUT /glossary':
        return send(res, 200, await writeGlossary(root, await readJson<{ terms?: unknown; rev?: unknown }>(req)));

      case 'GET /settings':
        return send(res, 200, JSON.parse(await fs.readFile(path.join(root, 'src/settings.json'), 'utf8')));

      case 'PUT /settings': {
        const input = await readJson<Record<string, unknown>>(req);
        if (typeof input.title !== 'string' || !input.title.trim()) throw new HttpError(400, 'ต้องมีชื่อเว็บ');
        if (!Array.isArray(input.nav) || typeof input.author !== 'object') throw new HttpError(400, 'settings ไม่ครบ');
        const file = path.join(root, 'src/settings.json');
        await withLock([file], () => writeAtomic(root, file, JSON.stringify(input, null, 2) + '\n'));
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

      // Deleting moves to the trash: a file that was never committed could not be recovered from git.
      case 'DELETE /media':
      case 'DELETE /entry': {
        const abs =
          url.pathname === '/media'
            ? mediaFile(root, url.searchParams.get('url'))
            : contentFile(root, url.searchParams.get('path'));
        const { id } = await withLock([abs], async () => {
          if (!(await exists(abs))) throw new HttpError(404, 'ไม่มีไฟล์นี้แล้ว');
          return trash(root, abs);
        });
        return send(res, 200, { ok: true, id });
      }

      case 'GET /trash':
        return send(res, 200, { items: await listTrash(root) });

      case 'POST /trash/restore': {
        const { id } = await readJson<{ id: string }>(req);
        const item = await restore(root, String(id), (rel) =>
          rel.startsWith('public/') ? mediaFile(root, rel.slice('public'.length)) : contentFile(root, rel),
        );
        await updateRedirects(root);
        return send(res, 200, { ok: true, path: item.path });
      }

      case 'POST /upload': {
        const image = url.searchParams.get('kind') === 'image';
        const dir = url.searchParams.get('dir') ?? '';
        if (!MEDIA_DIR.test(dir)) {
          throw new HttpError(400, 'โฟลเดอร์ใช้ได้เฉพาะ a-z, 0-9, -, _ และ / เช่น pwnbook/kernel/intro');
        }
        const name = safeFileName(url.searchParams.get('name') ?? 'file');
        const ext = path.extname(name);
        if (ACTIVE_TYPES.includes(ext) || (ext === '.svg' && !image)) {
          throw new HttpError(400, `ไม่รับไฟล์ ${ext} เพราะเปิดบนเว็บแล้วรัน script ได้ ให้ zip ก่อนอัป`);
        }
        const data = await readBody(
          req,
          UPLOAD_LIMIT,
          'ไฟล์ใหญ่เกิน 25 MiB ซึ่ง Cloudflare ไม่รับ ให้อัปขึ้น GitHub Releases แล้วใส่ลิงก์แทน',
        );
        if (data.length === 0) throw new HttpError(400, 'empty upload');
        const publicDir = path.join(root, image ? 'public/images' : 'public/downloads', dir);
        const target = await withLock([publicDir], async () => {
          const free = await uniquePath(publicDir, name);
          await writeAtomic(root, free, data);
          return free;
        });
        return send(res, 201, {
          url: '/' + toPosix(path.relative(path.join(root, 'public'), target)),
          name: path.basename(target),
          size: data.length,
        });
      }

      case 'GET /git':
        return send(res, 200, await gitStatus(root, url.searchParams.get('fetch') === '1'));

      case 'GET /git/diff':
        return send(res, 200, await gitDiff(root, url.searchParams.get('path')));

      case 'POST /publish': {
        const input = await readJson<{ message?: string; ignoreProblems?: boolean }>(req);
        if (!input.ignoreProblems) {
          const files = (await siteProblems(root)).filter((file) => file.problems.some((p) => p.level === 'error'));
          if (files.length) throw new HttpError(422, 'มีไฟล์ที่ทำให้ build พังหรือลิงก์เสีย แก้ก่อน publish', { code: 'problems', files });
        }
        // One publish at a time: two would race on the index.
        const done = await withLock([path.join(root, '.git')], () => publish(root, String(input.message ?? '').trim()));
        return send(res, 200, { ok: true, ...done });
      }

      default:
        throw new HttpError(404, `no route ${route}`);
    }
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, ...err.extra });
    throw err;
  }
}

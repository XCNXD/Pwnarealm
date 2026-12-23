import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { HttpError } from './http.ts';

export const MEDIA_DIRS = ['public/images', 'public/downloads'];
/** Deleted and overwritten files, kept out of git. */
const TRASH = '.admin-trash';
const TRASH_KEEP = 100;

export const toPosix = (p: string) => p.split(path.sep).join('/');

export const exists = (file: string) =>
  fs.access(file).then(
    () => true,
    () => false,
  );

/** `fs.readFile`, with a 404 for a file that is gone. */
export const readOr404 = (root: string, abs: string) =>
  fs.readFile(abs).catch((err: NodeJS.ErrnoException) => {
    throw err.code === 'ENOENT' ? new HttpError(404, `ไม่มีไฟล์ ${toPosix(path.relative(root, abs))} แล้ว`) : err;
  });

export async function listFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}

export const listMarkdown = async (dir: string) => (await listFiles(dir)).filter((file) => file.endsWith('.md'));

/** Whether a file of exactly this spelling exists; `fs.access` also finds `Foo.md` for `foo.md` on Windows and macOS. */
export async function existsExact(abs: string) {
  const names = await fs.readdir(path.dirname(abs)).catch((): string[] => []);
  return names.includes(path.basename(abs));
}

/* ----------------------------------------------------------------------------
 * Locks and atomic writes
 * ------------------------------------------------------------------------- */

const tails = new Map<string, Promise<void>>();

/**
 * Run `task` while nothing else holds any of `paths`. Every read-change-write of a file goes
 * through here, so an autosave, a reorder and a move of the same entry happen one after another.
 */
export function withLock<T>(paths: string[], task: () => Promise<T>): Promise<T> {
  // Lowercase: Windows and macOS treat `A.md` and `a.md` as one file. Always taken in the same
  // order, so two tasks that need the same pair cannot wait on each other.
  const keys = [...new Set(paths.map((abs) => path.resolve(abs).toLowerCase()))].sort();
  const take = (i: number): Promise<T> => {
    if (i === keys.length) return task();
    const key = keys[i];
    const result = (tails.get(key) ?? Promise.resolve()).then(() => take(i + 1));
    const tail = result.then(
      () => {},
      () => {},
    );
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
  return take(0);
}

/** On Windows a reader (the dev server's watcher, antivirus) can hold the target for a moment. */
async function rename(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      const busy = ['EPERM', 'EBUSY', 'EACCES'].includes((err as NodeJS.ErrnoException).code ?? '');
      if (!busy || attempt === 5) throw err;
      await sleep(20 * 2 ** attempt);
    }
  }
}

/** Move a file, creating the folder it goes to. */
export async function moveFile(from: string, to: string) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  await rename(from, to);
}

/**
 * Replace `abs` in one step: a crash or a second writer never leaves half a file. The temporary
 * file lives in the trash folder, which git, the content loader and Tailwind all ignore.
 */
export async function writeAtomic(root: string, abs: string, data: string | Buffer) {
  const tmp = path.join(root, TRASH, 'tmp', randomBytes(8).toString('hex'));
  await fs.mkdir(path.dirname(tmp), { recursive: true });
  await fs.mkdir(path.dirname(abs), { recursive: true });
  try {
    await fs.writeFile(tmp, data);
    await rename(tmp, abs);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

/* ----------------------------------------------------------------------------
 * Trash
 * ------------------------------------------------------------------------- */

export interface TrashItem {
  id: string;
  /** Where the file was, relative to the repo. */
  path: string;
  /** Epoch milliseconds. */
  deletedAt: number;
}

const trashIndex = (root: string) => path.join(root, TRASH, 'index.json');
const TRASH_ID = /^[a-z0-9]+-[a-f0-9]+$/;

/** Newest first. */
export async function listTrash(root: string): Promise<TrashItem[]> {
  const text = await fs.readFile(trashIndex(root), 'utf8').catch(() => '[]');
  try {
    return (JSON.parse(text) as TrashItem[]).filter((item) => TRASH_ID.test(item.id) && typeof item.path === 'string');
  } catch {
    return [];
  }
}

/**
 * Put a file in the trash and take it away from where it was. With `bytes`, those are stored
 * instead and the file stays: the version a forced save is about to overwrite.
 */
export function trash(root: string, abs: string, bytes?: Buffer): Promise<TrashItem> {
  return withLock([trashIndex(root)], async () => {
    const deletedAt = Date.now();
    const item = { id: `${deletedAt.toString(36)}-${randomBytes(4).toString('hex')}`, path: toPosix(path.relative(root, abs)), deletedAt };
    const stored = path.join(root, TRASH, item.id);
    if (bytes) await writeAtomic(root, stored, bytes);
    else await moveFile(abs, stored);
    const items = [item, ...(await listTrash(root))];
    await Promise.all(items.slice(TRASH_KEEP).map((old) => fs.rm(path.join(root, TRASH, old.id), { force: true })));
    await writeAtomic(root, trashIndex(root), JSON.stringify(items.slice(0, TRASH_KEEP), null, 2));
    return item;
  });
}

/**
 * Put a trashed file back. `resolve` turns the stored path into the file, refusing one outside
 * the editor's folders. The file's lock is taken before the trash's, as a delete does.
 */
export async function restore(root: string, id: string, resolve: (rel: string) => string): Promise<TrashItem> {
  const gone = new HttpError(404, 'ไม่มีไฟล์นี้ในถังขยะแล้ว');
  const item = (await listTrash(root)).find((candidate) => candidate.id === id);
  if (!item) throw gone;
  const abs = resolve(item.path);
  return withLock([abs], async () => {
    if (await exists(abs)) throw new HttpError(409, `${item.path} มีอยู่แล้ว ลบหรือย้ายไฟล์นั้นก่อน`);
    return withLock([trashIndex(root)], async () => {
      const items = await listTrash(root);
      if (!items.some((other) => other.id === id)) throw gone;
      await moveFile(path.join(root, TRASH, id), abs);
      await writeAtomic(root, trashIndex(root), JSON.stringify(items.filter((other) => other.id !== id), null, 2));
      return item;
    });
  });
}

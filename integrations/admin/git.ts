import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.ts';
import { exists } from './files.ts';

/** What Publish commits. Anything else in the working tree or the index is the author's own business. */
export const PUBLISH_PATHS = ['src/content', 'src/settings.json', 'public/images', 'public/downloads', 'public/_redirects'];
const DIFF_LIMIT = 256 * 1024;

/** Run git; a non-zero exit is an answer, not an exception. Output is not trimmed: `status -z` starts with a space. */
function tryGit(root: string, ...args: string[]) {
  const { promise, resolve, reject } = Promise.withResolvers<{ code: number; out: string; err: string }>();
  execFile(
    'git',
    ['-c', 'core.quotepath=false', ...args],
    // Never wait on a prompt nobody can see.
    { cwd: root, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    (error, out, err) => {
      if (error && typeof error.code !== 'number') reject(new HttpError(500, `รัน git ไม่ได้: ${error.message}`));
      else resolve({ code: error ? (error.code as number) : 0, out, err });
    },
  );
  return promise;
}

async function git(root: string, ...args: string[]) {
  const { code, out, err } = await tryGit(root, ...args);
  if (code !== 0) throw new HttpError(500, `git ${args[0]} ไม่สำเร็จ:\n${out}${err}`.trim());
  return out;
}

const list = (out: string) => out.split('\0').filter(Boolean);

/** The file as the last commit has it, or undefined when it is not in it. */
export async function committed(root: string, rel: string) {
  const { code, out } = await tryGit(root, 'show', `HEAD:${rel}`);
  return code === 0 ? out : undefined;
}

/** Commits here that the remote lacks, and the other way round, as of the last fetch. */
async function distance(root: string) {
  const counted = await tryGit(root, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD');
  if (counted.code === 0) {
    const [behind, ahead] = counted.out.trim().split(/\s+/).map(Number);
    return { upstream: true, ahead, behind };
  }
  // A branch that was never pushed: everything no remote has is ahead.
  const unpushed = await tryGit(root, 'rev-list', '--count', 'HEAD', '--not', '--remotes');
  return { upstream: false, ahead: unpushed.code === 0 ? Number(unpushed.out) : 0, behind: 0 };
}

async function branches(root: string) {
  const branch = (await git(root, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
  const settings = JSON.parse(await fs.readFile(path.join(root, 'src/settings.json'), 'utf8')) as { branch?: unknown };
  // The branch the live site is built from.
  const expectedBranch = typeof settings.branch === 'string' && settings.branch ? settings.branch : 'main';
  return { branch, expectedBranch };
}

/** `fetch` asks the remote first, so `behind` is current; without it nothing touches the network. */
export async function gitStatus(root: string, fetch: boolean) {
  // Offline is fine here: the counts are then as of the last fetch.
  if (fetch) await tryGit(root, 'fetch', '--quiet');
  const [names, { ahead, behind }, status] = await Promise.all([
    branches(root),
    distance(root),
    git(root, 'status', '--porcelain', '-z', '--untracked-files=all', '--', ...PUBLISH_PATHS),
  ]);
  const entries = list(status);
  const changes: { code: string; path: string }[] = [];
  for (let i = 0; i < entries.length; i++) {
    const code = entries[i].slice(0, 2);
    changes.push({ code: code.trim(), path: entries[i].slice(3) });
    // A rename or copy is followed by the path it came from.
    if (/[RC]/.test(code)) i++;
  }
  return { ...names, ahead, behind, changes };
}

/** What Publish would change in one file, as a unified diff. */
export async function gitDiff(root: string, rel: string | null) {
  const abs = path.resolve(root, rel ?? '');
  const inside = PUBLISH_PATHS.some((p) => {
    const base = path.resolve(root, p);
    return abs === base || abs.startsWith(base + path.sep);
  });
  if (!rel || !inside) throw new HttpError(400, `not a publish path: ${rel}`);
  const tracked = (await tryGit(root, 'ls-files', '--error-unmatch', '--', rel)).code === 0;
  // A new file has no side to compare with; `--no-index` exits 1 when the two differ, which they do.
  const { code, out, err } = tracked
    ? await tryGit(root, 'diff', '--no-ext-diff', 'HEAD', '--', rel)
    : await tryGit(root, 'diff', '--no-ext-diff', '--no-index', '--', '/dev/null', rel);
  if (code > 1 || (tracked && code !== 0)) throw new HttpError(500, `git diff ไม่สำเร็จ:\n${err}`.trim());
  return out.length > DIFF_LIMIT ? { diff: out.slice(0, DIFF_LIMIT), truncated: true } : { diff: out };
}

/**
 * Put our commits on top of what the remote has. On a conflict everything goes back to how it
 * was, the commits included, and the files that clash are reported.
 *
 * Uncommitted work outside the publish paths is set aside by hand rather than with
 * `--autostash`, which would bring staged changes back unstaged. Returns a warning when that
 * work could not be put back.
 */
async function rebaseOnUpstream(root: string) {
  const dirty = (await git(root, 'status', '--porcelain', '--untracked-files=no')).trim() !== '';
  if (dirty) await git(root, 'stash', 'push', '--quiet');
  const rebase = await tryGit(root, 'rebase', '@{upstream}');
  const conflicts = rebase.code === 0 ? [] : list(await git(root, 'diff', '--name-only', '--diff-filter=U', '-z'));
  if (rebase.code !== 0) await tryGit(root, 'rebase', '--abort');
  let warning: string | undefined;
  if (dirty && (await tryGit(root, 'stash', 'pop', '--index', '--quiet')).code !== 0) {
    // The remote changed a file that has uncommitted edits here. git leaves its conflict marks in the file and keeps the stash.
    const plain = await tryGit(root, 'stash', 'pop', '--quiet');
    if (plain.code !== 0) warning = 'งานที่ยังไม่ commit นอกเนื้อหาเว็บชนกับของบน GitHub แก้ส่วนที่มี <<<<<<< ในไฟล์นั้น สำเนาก่อนชนยังอยู่ใน git stash';
  }
  if (conflicts.length) {
    throw new HttpError(409, 'บน GitHub มีคนแก้ไฟล์เดียวกัน รวมกันเองไม่ได้ commit ยังอยู่ในเครื่อง ให้รัน git pull --rebase แล้วแก้ส่วนที่ชนกัน', {
      code: 'conflict',
      files: conflicts,
    });
  }
  if (rebase.code !== 0) throw new HttpError(500, `git rebase ไม่สำเร็จ:\n${rebase.out}${rebase.err}`.trim());
  return warning;
}

/**
 * Commit the publish paths and push. A commit that could not be pushed stays, and the next call
 * pushes it: with nothing new to commit this is a plain push.
 */
export async function publish(root: string, message: string) {
  const log: string[] = [];
  // `git add` and `git commit` stop at a path that neither exists nor is tracked.
  const tracked = list(await git(root, 'ls-files', '-z', '--', ...PUBLISH_PATHS));
  const under = (file: string, p: string) => file === p || file.startsWith(p + '/');
  const present: string[] = [];
  for (const p of PUBLISH_PATHS) {
    if (tracked.some((file) => under(file, p)) || (await exists(path.join(root, p)))) present.push(p);
  }
  if (present.length) await git(root, 'add', '--all', '--', ...present);
  const staged = list(await git(root, 'diff', '--cached', '--name-only', '-z', '--', ...PUBLISH_PATHS));
  const { upstream, ahead } = await distance(root);
  if (staged.length === 0 && ahead === 0) throw new HttpError(400, 'ไม่มีอะไรเปลี่ยนแปลง');
  if (staged.length) {
    if (!message) throw new HttpError(400, 'ต้องมีข้อความ commit');
    // Naming the paths commits only them: code staged in a terminal stays staged.
    const paths = PUBLISH_PATHS.filter((p) => staged.some((file) => under(file, p)));
    log.push(await git(root, 'commit', '-m', message, '--', ...paths));
  }

  const { branch, expectedBranch } = await branches(root);
  let warning: string | undefined;
  if (upstream) {
    log.push(await git(root, 'fetch'));
    // Someone pushed in between, most likely an edit made on GitHub.
    if ((await distance(root)).behind > 0) warning = await rebaseOnUpstream(root);
    const pushed = await tryGit(root, 'push');
    if (pushed.code !== 0) {
      throw new HttpError(500, `git push ไม่สำเร็จ commit ยังอยู่ในเครื่อง กด Publish อีกครั้งเพื่อ push ใหม่\n${pushed.err}${warning ?? ''}`.trim());
    }
    log.push(pushed.err);
  } else {
    log.push(await git(root, 'push', '--set-upstream', 'origin', branch));
  }
  const text = log.map((part) => part.trim()).filter(Boolean).join('\n');
  return { branch, live: branch === expectedBranch, log: text, ...(warning && { warning }) };
}

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export type Kind = 'post' | 'lesson';
export type Frontmatter = Record<string, unknown>;
export interface EntryRef {
  path: string;
  kind: Kind;
  id: string;
  url: string;
}
export interface ListedEntry extends EntryRef {
  frontmatter: Frontmatter;
  /** Set when the frontmatter cannot be parsed; the entry then opens as raw text. */
  error?: string;
}
export interface OpenEntry extends EntryRef {
  frontmatter: Frontmatter;
  body: string;
  /** The whole file, held instead of `frontmatter` and `body` while the frontmatter cannot be parsed. */
  raw?: string;
  error?: string;
}
/** GET /entry: the entry plus a hash of the bytes on disk, which every later write has to quote. */
export interface LoadedEntry extends EntryRef {
  rev: string;
  frontmatter?: Frontmatter;
  body?: string;
  raw?: string;
  error?: string;
}
export interface SectionDef {
  id: string;
  title: string;
  description?: string;
  order?: number;
}
export interface GitChange {
  code: string;
  path: string;
}
export interface GitState {
  branch: string;
  /** The branch the live site builds from (settings.json). */
  expectedBranch: string;
  ahead: number;
  behind: number;
  changes: GitChange[];
}
/** Something in a saved file that breaks the build (`error`) or will not work on the site (`warning`). */
export interface Problem {
  level: 'error' | 'warning';
  message: string;
  /** 1-based line in the text the editor shows for that file. */
  line?: number;
  /** Dotted frontmatter path, e.g. `credit.url`. */
  field?: string;
}
export interface ProblemFile {
  path: string;
  title: string;
  /** `data` is a YAML file of the content folder (sections, glossary), not an entry. */
  kind: Kind | 'data';
  problems: Problem[];
}
export interface TrashItem {
  id: string;
  path: string;
  deletedAt: number;
}
export type Notify = (text: string, error?: boolean) => void;
/** Open the file a problem was found in and put the caret on it. */
export type OpenProblem = (file: ProblemFile, problem?: Problem) => void;

/** A file under public/images or public/downloads, as listed by GET /media. */
export interface MediaFile {
  url: string;
  size: number;
  modified: number;
  usedBy: string[];
}
export const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
export const isImageFile = (file: File) => file.type.startsWith('image/') || IMAGE.test(file.name);
export const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** Cloudflare refuses a single static asset above this, so the server refuses the upload. */
export const MAX_UPLOAD = 25 * 1024 * 1024;

/** A failed API call. `code` tells apart the failures the UI answers with a choice instead of a toast. */
export class ApiError extends Error {
  readonly code?: string;
  readonly files?: unknown;
  constructor(
    readonly status: number,
    data: { error?: string; code?: string; files?: unknown },
    fallback: string,
  ) {
    super(data.error ?? fallback);
    this.code = data.code;
    this.files = data.files;
  }
}

export async function api<T>(route: string, init: RequestInit = {}): Promise<T> {
  // The server only answers requests that carry this header: a cross-site page cannot set it.
  const headers = new Headers(init.headers);
  headers.set('x-pwn-admin', '1');
  const res = await fetch(`/__admin/api${route}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data, res.statusText || `HTTP ${res.status}`);
  return data as T;
}

export const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

export const toSlug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Upload name as the server will store it: inner dots survive, so `libc.so.6` and `chall.tar.gz` keep their names. */
export const toFileName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '') || 'file';

/** Ctrl/Cmd+S for the view that is showing. Matched by physical key: on the Thai layout `e.key` is a Thai letter. */
export function useSaveShortcut(active: boolean, save: () => void) {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== 'KeyS') return;
      e.preventDefault();
      latest.current();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [active]);
}

export const inputCls =
  'w-full rounded-lg border border-line bg-page px-3 py-1.5 text-sm outline-none transition focus:border-primary';
export const errorText = 'text-red-600 dark:text-red-400';
export const warnText = 'text-amber-600 dark:text-amber-400';

/** `wide` spans both columns of a form grid that sits in an `@container`. `name` lets a problem's `field` find the input. */
export function Field(props: { label: string; children: ReactNode; wide?: boolean; name?: string; error?: string }) {
  const { label, children, wide, name, error } = props;
  return (
    <label className={`block ${wide ? '@xl:col-span-2' : ''}`} data-field={name}>
      <span className="mb-1 block text-xs font-bold text-muted">{label}</span>
      {children}
      {error && <span className={`mt-1 block text-xs ${errorText}`}>{error}</span>}
    </label>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; width?: string }) {
  const { title, onClose, children, width = 'max-w-lg' } = props;
  const box = useRef<HTMLDivElement>(null);
  // Keyboard users start inside the dialog, unless a field in it already took focus.
  useEffect(() => {
    if (!box.current!.contains(document.activeElement)) box.current!.focus();
  }, []);
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`card flex max-h-full w-full flex-col p-4 shadow-2xl outline-none sm:p-6 ${width}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <p className="text-lg font-bold">{title}</p>
          <button className="icon-btn !size-8 shrink-0" onClick={onClose} aria-label="ปิด">
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

/** Open the OS file picker and hand back the chosen files. */
export function pickFiles(accept: string, multiple: boolean, then: (files: File[]) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  input.onchange = () => then([...(input.files ?? [])]);
  input.click();
}

/** Move the item at `from` so it lands at index `to` (HTML5 drag-and-drop reorder). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

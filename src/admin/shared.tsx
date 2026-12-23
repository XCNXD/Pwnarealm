import type { ReactNode } from 'react';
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
}
export interface OpenEntry extends EntryRef {
  frontmatter: Frontmatter;
  body: string;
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
export type Notify = (text: string, error?: boolean) => void;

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

export async function api<T>(route: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/__admin/api${route}`, init);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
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

export const inputCls =
  'w-full rounded-lg border border-line bg-page px-3 py-1.5 text-sm outline-none transition focus:border-primary';

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="mb-1 block text-xs font-bold text-muted">{label}</span>
      {children}
    </label>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; width?: string }) {
  const { title, onClose, children, width = 'max-w-lg' } = props;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className={`card flex max-h-full w-full flex-col p-6 shadow-2xl ${width}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <p className="text-lg font-bold">{title}</p>
          <button className="icon-btn !size-8" onClick={onClose}>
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

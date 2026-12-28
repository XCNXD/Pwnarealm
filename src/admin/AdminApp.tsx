import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Bold,
  BookA,
  BookOpen,
  Code,
  Copy,
  FolderInput,
  FolderTree,
  GripVertical,
  Images,
  PenLine,
  SlidersHorizontal,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode,
  FileUp,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Loader2,
  MemoryStick,
  MessageSquareWarning,
  Minus,
  Newspaper,
  PanelLeft,
  Plus,
  Quote,
  Rocket,
  Save,
  Settings2,
  Table,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';

import { convertDump } from '../lib/dump';
import { excerpt, firstImage } from '../lib/summary';
import { site } from '../site.config';
import { BlockMenu } from './BlockMenu';
import { GlossaryPanel } from './Glossary';
import { MediaPanel, SectionsPanel, SettingsPanel } from './Panels';
import { ProblemsPanel, PublishDialog } from './Publish';
import { MEMORY_TEMPLATE, type BlockTemplate } from './templates';
import { LivePreview, readPage } from './live-preview';
import { MediaPicker, UploadDialog, type Uploaded, type UploadRequest } from './Uploads';
import {
  api,
  ApiError,
  errorText,
  Field,
  inputCls,
  json,
  Modal,
  moveItem,
  pickFiles,
  str,
  toSlug,
  useSaveShortcut,
  warnText,
  type EntryRef,
  type Frontmatter,
  type GitState,
  type Kind,
  type ListedEntry,
  type LoadedEntry,
  type Notify,
  type OpenEntry,
  type OpenProblem,
  type Problem,
  type SectionDef,
} from './shared';

type Tab = 'content' | 'sections' | 'glossary' | 'media' | 'problems' | 'settings';
const TABS = [
  ['content', PenLine, 'เนื้อหา'],
  ['sections', FolderTree, 'Sections'],
  ['glossary', BookA, 'อภิธานศัพท์'],
  ['media', Images, 'ไฟล์/รูป'],
  ['problems', ListChecks, 'ตรวจทั้งเว็บ'],
  ['settings', SlidersHorizontal, 'ตั้งค่าเว็บ'],
] as const;

/** POST /move: where the file went, and which other entries link to its old URL. */
interface Moved extends EntryRef {
  /** Entries that still link to the old URL. */
  inbound: string[];
  /** Entries whose links the server already pointed at the new URL. */
  rewritten: string[];
}
type MovePatch = { slug?: string; section?: string };

const sectionOf = (id: string) => id.slice(0, id.lastIndexOf('/'));
/** Same order the site uses: hand-ordered posts by `order`, unordered ones above them by date. */
const byPostOrder = (a: ListedEntry, b: ListedEntry) =>
  Number(a.frontmatter.order ?? -Infinity) - Number(b.frontmatter.order ?? -Infinity) ||
  str(b.frontmatter.date).localeCompare(str(a.frontmatter.date));

/** Drop empty optional values so the content schema never sees `updated: ''` or a half-filled credit. */
function cleanFrontmatter(fm: Frontmatter): Frontmatter {
  const out: Frontmatter = {};
  for (const [k, v] of Object.entries(fm)) {
    if (k !== 'title' && (v === '' || v === undefined || v === null)) continue;
    if (Array.isArray(v) && v.length === 0 && k !== 'tags') continue;
    if (k === 'author') {
      // `author: Name` in a file written by hand is the same as `{ name: Name }`, and stays the short way without a link.
      const a = typeof v === 'string' ? { name: v } : (v as { name?: string; url?: string });
      const name = a?.name?.trim();
      if (!name) continue;
      out[k] = a.url?.trim() ? { name, url: a.url.trim() } : name;
      continue;
    }
    if (k === 'credit') {
      const c = v as { title?: string; url?: string; author?: string };
      if (!c?.title || !c?.url) continue;
      out[k] = c.author ? c : { title: c.title, url: c.url };
      continue;
    }
    out[k] = v;
  }
  return out;
}

/** A date from frontmatter with a one-click "today", so stamping an update is not a typing job. */
function DateField(props: { label: string; name: string; error?: string; value: unknown; onChange: (day: string) => void }) {
  const { label, name, error, value, onChange } = props;
  const today = () => {
    const now = new Date();
    // Local calendar date; toISOString() would give yesterday in UTC+7 mornings.
    onChange(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
  };
  return (
    <Field label={label} name={name} error={error}>
      <div className="flex gap-2">
        <input type="date" className={inputCls} value={str(value).slice(0, 10)} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn-ghost shrink-0 border border-line !py-1" onClick={today}>
          วันนี้
        </button>
      </div>
    </Field>
  );
}

/** A link or image in the open entry that will not work once published (POST /check). */
interface LinkIssue {
  index: number;
  length: number;
  line: number;
  target: string;
  message: string;
}

/** `exact` is for challenge files and attachments, which must go up byte for byte. */
type RequestUpload = (files: File[], exact?: boolean) => Promise<Uploaded[]>;
type PickImage = (then: (url: string) => void) => void;

/* ----------------------------------------------------------------------------
 * App
 * ------------------------------------------------------------------------- */

/** Sent to this window when content changed on disk, by a save here or by another program. */
const CONTENT_CHANGED = 'admin:content-changed';

// Saving a file makes the dev server reload every open page, which would drop the caret here.
// Vite's client skips a reload aimed at another page's .html path, so aim it elsewhere.
import.meta.hot?.on('vite:beforeFullReload', (payload) => {
  payload.path = '/__not-the-editor.html';
  window.dispatchEvent(new Event(CONTENT_CHANGED));
});

export default function AdminApp() {
  const [entries, setEntries] = useState<ListedEntry[]>([]);
  const [sections, setSections] = useState<SectionDef[]>([]);
  const [current, setCurrent] = useState<OpenEntry | null>(null);
  // Counts the times the editor was handed text from disk; each one starts the textarea over with a clean undo history.
  const [loads, setLoads] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [autosave, setAutosave] = useState(() => localStorage.getItem('admin:autosave') !== 'off');
  const [showPreview, setShowPreview] = useState(() => localStorage.getItem('admin:preview') !== 'off');
  const [showMeta, setShowMeta] = useState(true);
  // A phone shows the list or the editor, never both.
  const [showList, setShowList] = useState(true);
  const [dialog, setDialog] = useState<'new' | 'publish' | null>(null);
  const [git, setGit] = useState<GitState | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [filter, setFilter] = useState('');
  // Kept across a reload: saving the glossary restarts the dev server, which reloads this page.
  const [tab, setTab] = useState<Tab>(() => TABS.find(([id]) => id === sessionStorage.getItem('admin:tab'))?.[0] ?? 'content');
  const [sectionsDirty, setSectionsDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [glossaryDirty, setGlossaryDirty] = useState(false);
  const [newKind, setNewKind] = useState<{ kind: Kind; section?: string }>({ kind: 'post' });
  const [moving, setMoving] = useState(false);
  const [uploading, setUploading] = useState<UploadRequest | null>(null);
  const [picking, setPicking] = useState<((url: string) => void) | null>(null);
  const [issues, setIssues] = useState<LinkIssue[]>([]);
  // What the last save (or the whole-site check) reported for the open entry.
  const [problems, setProblems] = useState<Problem[]>([]);
  const [showIssues, setShowIssues] = useState(false);
  // The file changed on disk under the open entry; saving waits until the author picks a side.
  const [conflict, setConflict] = useState<{ shown: boolean } | null>(null);
  const [focus, setFocus] = useState<Problem | null>(null);
  const latest = useRef(current);
  latest.current = current;
  const unsavedText = useRef(dirty);
  unsavedText.current = dirty;
  // The rev each file had when the editor last read or wrote it. The server refuses a write that quotes an older one.
  const revs = useRef(new Map<string, string>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waitingSave = useRef<Promise<boolean> | null>(null);
  const toastTimer = useRef(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  /** The article in the preview page, once that page has loaded. */
  const preview = useRef<LivePreview | null>(null);
  /** The last render of unsaved text. */
  const live = useRef<{ url: string; title: string; html: string } | null>(null);
  const scroll = useRef({ url: '', y: 0 });

  const isRaw = current?.raw !== undefined;
  /** What the textarea holds: the body, or the whole file while its frontmatter is broken. */
  const text = current ? (current.raw ?? current.body) : '';

  const notify = useCallback((text: string, error = false) => {
    // An older toast's timer must not hide this one early.
    clearTimeout(toastTimer.current);
    setToast({ text, error });
    toastTimer.current = window.setTimeout(() => setToast(null), error ? 6000 : 2500);
  }, []);

  const refreshList = useCallback(async () => {
    const data = await api<{ entries: ListedEntry[]; sections: SectionDef[] }>('/entries');
    setEntries(data.entries.map((e) => ({ ...e, frontmatter: e.frontmatter ?? {} })));
    setSections(data.sections);
  }, []);

  /** `fetch` asks the remote first, so `behind` is current; without it the call never touches the network. */
  const refreshGit = useCallback(async (fetch?: boolean) => {
    try {
      setGit(await api<GitState>(fetch === true ? '/git?fetch=1' : '/git'));
    } catch {
      setGit(null);
    }
  }, []);

  useEffect(() => {
    refreshList().catch((e: Error) => notify(e.message, true));
    refreshGit();
  }, [refreshList, refreshGit, notify]);

  useEffect(() => localStorage.setItem('admin:autosave', autosave ? 'on' : 'off'), [autosave]);
  useEffect(() => localStorage.setItem('admin:preview', showPreview ? 'on' : 'off'), [showPreview]);
  useEffect(() => sessionStorage.setItem('admin:tab', tab), [tab]);

  /** Run file operations one at a time: a save, a reorder and a move of the same file must never overlap. */
  const exclusive = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(fn);
    queue.current = run.catch(() => {});
    return run;
  }, []);

  /** Write the open entry as it is right now. False when it did not reach the disk. */
  const write = useCallback(
    async (force: boolean) => {
      const entry = latest.current;
      if (!entry) return true;
      setSaving(true);
      try {
        const content = entry.raw !== undefined ? { raw: entry.raw } : { frontmatter: cleanFrontmatter(entry.frontmatter), body: entry.body };
        const saved = await api<{ rev: string; savedAt: number; problems?: Problem[] }>(
          '/entry',
          json('PUT', { path: entry.path, ...content, rev: revs.current.get(entry.path), ...(force && { force }) }),
        );
        revs.current.set(entry.path, saved.rev);
        if (latest.current?.path === entry.path) {
          setProblems(saved.problems ?? []);
          setSavedAt(saved.savedAt);
          setConflict(null);
          // Keystrokes that landed while the request was in flight still need saving.
          if (latest.current === entry) setDirty(false);
        }
        refreshList().catch(() => {});
        refreshGit();
        return true;
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'changed') notify((e as Error).message, true);
        else if (latest.current?.path === entry.path) setConflict({ shown: true });
        return false;
      } finally {
        setSaving(false);
      }
    },
    [notify, refreshList, refreshGit],
  );

  /** Save the open entry. At most one save waits behind the one in flight, and it reads the newest text when its turn comes. */
  const save = useCallback(() => {
    waitingSave.current ??= exclusive(() => {
      waitingSave.current = null;
      return write(false);
    });
    return waitingSave.current;
  }, [exclusive, write]);

  /** Put an entry on screen as it is on disk. */
  const show = useCallback((loaded: LoadedEntry) => {
    const { rev, ...entry } = loaded;
    revs.current.set(entry.path, rev);
    setCurrent({ ...entry, frontmatter: entry.frontmatter ?? {}, body: entry.body ?? '' });
    setLoads((n) => n + 1);
    setDirty(false);
    setSavedAt(null);
    setProblems([]);
    setConflict(null);
    setShowIssues(false);
    history.replaceState(null, '', `?path=${encodeURIComponent(entry.path)}`);
  }, []);

  const read = useCallback(
    (path: string) => exclusive(() => api<LoadedEntry>(`/entry?path=${encodeURIComponent(path)}`)),
    [exclusive],
  );

  /** Open an entry. False when the author kept the current one or it could not be read. */
  const open = useCallback(
    async (path: string) => {
      if (dirty) {
        // With autosave on, the text would have been written a second later anyway. Otherwise the author decides.
        const before = latest.current;
        const saved = autosave && !conflict && (await save()) && latest.current === before;
        if (!saved && !confirm('ยังไม่ได้บันทึก จะเปิดเรื่องอื่นเลยไหม?')) return false;
      }
      try {
        show(await read(path));
        setShowList(false);
        return true;
      } catch (e) {
        notify((e as Error).message, true);
        return false;
      }
    },
    [dirty, autosave, conflict, save, show, read, notify],
  );

  // Reopen the last entry after a page reload.
  useEffect(() => {
    const path = new URLSearchParams(location.search).get('path');
    if (path) open(path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Put the last live render into the preview page, if it still shows the entry it was made for.
  const paint = useCallback(() => {
    const page = preview.current;
    const now = live.current;
    if (!page || !now || page.doc !== frame.current?.contentDocument || page.doc.location.pathname !== now.url) return;
    page.paint(now.html);
    page.title(now.title);
  }, []);

  // Live preview: render unsaved text with the site's own Markdown pipeline while typing.
  const previewUrl = current?.url;
  const previewPath = current?.path;
  const previewBody = current?.body;
  const previewFrontmatter = current?.frontmatter;
  useEffect(() => {
    if (!dirty || !showPreview || !previewUrl || isRaw) return;
    const abort = new AbortController();
    const t = setTimeout(async () => {
      try {
        const { html } = await api<{ html: string }>('/render', {
          ...json('POST', { path: previewPath, frontmatter: cleanFrontmatter(previewFrontmatter!), body: previewBody }),
          signal: abort.signal,
        });
        live.current = { url: new URL(previewUrl, location.href).pathname, title: String(previewFrontmatter!.title ?? ''), html };
        paint();
      } catch {
        // Half-typed Markdown or a superseded request: keep showing the last good render.
      }
    }, 150);
    return () => {
      clearTimeout(t);
      abort.abort();
    };
  }, [dirty, showPreview, previewUrl, previewPath, previewBody, previewFrontmatter, isRaw, paint]);

  // After a reload the preview keeps its place and any newer unsaved text.
  const onPreviewLoad = async () => {
    const win = frame.current?.contentWindow;
    if (!win || !previewUrl) return;
    // Not smoothly, as the site's own scrolling is: the way there would be remembered as the place. For the same reason the browser must not try too.
    win.history.scrollRestoration = 'manual';
    if (scroll.current.url === previewUrl) win.scrollTo({ top: scroll.current.y, behavior: 'instant' });
    else scroll.current = { url: previewUrl, y: 0 };
    win.addEventListener('scroll', () => (scroll.current.y = win.scrollY), { passive: true });
    preview.current = null;
    const doc = win.document;
    // Without the page's source (it was moved or deleted) there is nothing to compare new text with.
    const source = await readPage(previewUrl).catch(() => null);
    if (!source || frame.current?.contentDocument !== doc) return;
    preview.current = new LivePreview(doc, source);
    paint();
  };

  // Saved content does not reload the preview (src/layouts/Base.astro). The article is painted already;
  // what is around it, such as the date and the number of words, follows from here.
  useEffect(() => {
    if (!previewUrl) return;
    const onChange = async () => {
      const page = preview.current;
      const source = page && (await readPage(previewUrl).catch(() => null));
      if (!source || preview.current !== page) return;
      page.around(source);
      // Nothing unsaved: what is on disk is the newest text, whoever wrote it.
      if (unsavedText.current) return paint();
      live.current = null;
      page.paint(source.body.innerHTML);
    };
    window.addEventListener(CONTENT_CHANGED, onChange);
    return () => window.removeEventListener(CONTENT_CHANGED, onChange);
  }, [previewUrl, paint]);

  // Broken links and missing images, rechecked a moment after typing stops.
  const checkedPath = current?.path;
  const checkedBody = current ? text : undefined;
  useEffect(() => {
    if (checkedBody === undefined) return setIssues([]);
    const abort = new AbortController();
    const t = setTimeout(() => {
      api<{ issues: LinkIssue[] }>('/check', { ...json('POST', { body: checkedBody }), signal: abort.signal }).then(
        (r) => setIssues(r.issues),
        () => {},
      );
    }, 500);
    return () => {
      clearTimeout(t);
      abort.abort();
    };
  }, [checkedPath, checkedBody]);

  const jumpTo = (index: number, length: number) => {
    const ta = textarea.current;
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(index, index + length);
    // Selecting does not scroll a textarea. Lay the text before the spot out in a copy of
    // the textarea's box to learn how far down it sits (long Thai lines wrap, so counting lines is off).
    const mirror = document.createElement('div');
    const style = getComputedStyle(ta);
    mirror.style.cssText = `position:absolute;visibility:hidden;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:break-word;width:${ta.clientWidth}px;font:${style.font};padding:${style.padding};`;
    mirror.textContent = ta.value.slice(0, index);
    document.body.append(mirror);
    ta.scrollTop = mirror.offsetHeight - ta.clientHeight / 3;
    mirror.remove();
  };

  /** Go to where a problem was reported: its line in the text, or its field in the form. */
  const reveal = (problem: Problem) => {
    setShowIssues(false);
    if (problem.field) setShowMeta(true);
    // A fresh object each time, so asking for the same spot twice goes there twice.
    setFocus({ ...problem });
  };
  // Runs once the entry (and the form, if it was closed) is on screen.
  useEffect(() => {
    if (!focus) return;
    if (focus.line !== undefined) {
      const value = textarea.current?.value ?? '';
      let index = 0;
      for (let line = 1; line < focus.line; line++) {
        const next = value.indexOf('\n', index);
        if (next === -1) break;
        index = next + 1;
      }
      const end = value.indexOf('\n', index);
      jumpTo(index, (end === -1 ? value.length : end) - index);
    } else if (focus.field) {
      document.querySelector<HTMLElement>(`[data-field="${focus.field.split('.')[0]}"] :is(input, select, summary)`)?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // Autosave 1s after the last keystroke.
  useEffect(() => {
    if (!autosave || !dirty || conflict) return;
    const t = setTimeout(save, 1000);
    return () => clearTimeout(t);
  }, [autosave, dirty, conflict, current, save]);

  const unsaved = [dirty && 'เรื่องที่เปิดอยู่', sectionsDirty && 'Sections', glossaryDirty && 'อภิธานศัพท์', settingsDirty && 'ตั้งค่าเว็บ']
    .filter(Boolean)
    .join(', ');
  // The Sections, glossary and settings tabs answer Ctrl+S themselves; everywhere else it must at least not open the browser's dialog.
  useSaveShortcut(tab !== 'sections' && tab !== 'glossary' && tab !== 'settings', () => {
    if (tab === 'content') save();
  });
  useEffect(() => {
    if (!unsaved) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', onUnload);
    return () => removeEventListener('beforeunload', onUnload);
  }, [unsaved]);

  const setText = (value: string) => {
    setCurrent((c) => c && (c.raw !== undefined ? { ...c, raw: value } : { ...c, body: value }));
    setDirty(true);
  };
  const setField = (key: string, value: unknown) =>
    setCurrent((c) => {
      if (!c) return c;
      setDirty(true);
      return { ...c, frontmatter: { ...c.frontmatter, [key]: value } };
    });

  // Every upload from the editor passes through the naming dialog; it resolves with what went up.
  const mediaDir = current ? `${current.kind === 'post' ? 'posts' : 'pwnbook'}/${current.id}` : undefined;
  const requestUpload: RequestUpload = (files, exact) => {
    if (!current || !mediaDir || files.length === 0) return Promise.resolve([]);
    const { promise, resolve } = Promise.withResolvers<Uploaded[]>();
    setUploading({ files, dir: mediaDir, stem: current.id.slice(current.id.lastIndexOf('/') + 1), exact, resolve });
    return promise;
  };
  const pickImage: PickImage = (then) => setPicking(() => then);

  /** Run a list-changing action on its own turn in the file queue, then refresh the sidebar and the publish counter. */
  const act = (fn: () => Promise<unknown>) =>
    exclusive(async () => {
      try {
        await fn();
        await refreshList();
        refreshGit();
      } catch (e) {
        notify((e as Error).message, true);
      }
    });

  const remove = () => {
    if (!current || !confirm(`ลบ ${current.path} ?\nไฟล์จะย้ายไปถังขยะ กู้คืนได้ที่แท็บ ไฟล์/รูป`)) return;
    const { path } = current;
    return act(async () => {
      await api(`/entry?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
      if (latest.current?.path !== path) return;
      setCurrent(null);
      setDirty(false);
      setConflict(null);
      setShowList(true);
      history.replaceState(null, '', location.pathname);
    });
  };

  const reorder = (paths: string[], clear = false) =>
    act(async () => {
      await api('/reorder', json('POST', { paths, clear }));
      const path = latest.current?.path;
      if (!path || !paths.includes(path)) return;
      // The server rewrote the open file. Take its new rev, and its `order` so a later save does not undo the drag.
      const fresh = await api<LoadedEntry>(`/entry?path=${encodeURIComponent(path)}`);
      revs.current.set(path, fresh.rev);
      setCurrent((c) => (c?.path === path ? { ...c, frontmatter: { ...c.frontmatter, order: fresh.frontmatter?.order } } : c));
    });

  /** Rename or move an entry and bring the open entry in line with what the server did. True when the file moved. */
  const move = async (entry: EntryRef, patch: MovePatch, rewriteLinks = false) => {
    // Unsaved text has to be on disk first: the file is about to move, and fixing links may rewrite the open entry.
    if (dirty && !(await save())) return false;
    return exclusive(async () => {
      let moved: Moved;
      try {
        moved = await api<Moved>('/move', json('POST', { path: entry.path, ...patch, ...(rewriteLinks && { rewriteLinks }) }));
      } catch (e) {
        notify((e as Error).message, true);
        return false;
      }
      const open = latest.current;
      const openPath = open?.path === entry.path ? moved.path : open?.path;
      if (open && openPath !== open.path) {
        // A move keeps the bytes, so the rev travels with the file.
        revs.current.set(moved.path, revs.current.get(entry.path) ?? '');
        setCurrent((c) => (c?.path === entry.path ? { ...c, path: moved.path, kind: moved.kind, id: moved.id, url: moved.url } : c));
        history.replaceState(null, '', `?path=${encodeURIComponent(moved.path)}`);
      }
      try {
        let { rewritten } = moved;
        const ask = `${moved.inbound.length} เรื่องยังลิงก์มาที่ URL เก่า:\n${moved.inbound.join('\n')}\n\nแก้ลิงก์ให้ชี้ URL ใหม่เลยไหม?`;
        if (moved.inbound.length > 0 && confirm(ask)) {
          rewritten = (await api<{ rewritten: string[] }>('/rewrite-links', json('POST', { from: entry.url, to: moved.url }))).rewritten;
        }
        if (open && openPath && rewritten.includes(openPath)) {
          // The open entry's own links were rewritten on disk. Show that version, unless there is typing since the
          // move began: then the text and the old rev stay, and the next save asks which version wins.
          const fresh = await api<LoadedEntry>(`/entry?path=${encodeURIComponent(openPath)}`);
          const now = latest.current;
          if (now && now.body === open.body && now.raw === open.raw && now.frontmatter === open.frontmatter) show(fresh);
        }
      } catch (e) {
        notify((e as Error).message, true);
      }
      await refreshList().catch(() => {});
      refreshGit();
      return true;
    });
  };

  const moveToSection = (path: string, section: string) => {
    const entry = entries.find((e) => e.path === path);
    if (entry) move(entry, { section });
  };

  const duplicate = () =>
    act(async () => {
      if (!current) return;
      const copy = await api<EntryRef>('/duplicate', json('POST', { path: current.path }));
      notify(`สร้างสำเนา ${copy.path} แล้ว`);
    });

  const openNew = (kind: Kind, section?: string) => {
    setNewKind({ kind, section });
    setDialog('new');
  };

  const openProblem: OpenProblem = async (file, problem) => {
    setDialog(null);
    if (file.kind === 'data') {
      // sections.yaml has its own tab; the other data files have no editor here.
      if (file.path.endsWith('/sections.yaml')) setTab('sections');
      else notify(`${file.path} ต้องแก้ในโปรแกรมแก้โค้ด`, true);
      return;
    }
    if (current?.path !== file.path) {
      if (!(await open(file.path))) return;
      // Links are rechecked live once the entry is open; frontmatter problems are only known from this report until the next save.
      setProblems(file.problems.filter((p) => p.field !== undefined));
    }
    setTab('content');
    setShowList(false);
    if (problem) reveal(problem);
  };

  // While the frontmatter is broken the list is the one place that says whether the last save fixed it.
  const listed = entries.find((e) => e.path === current?.path);
  const rawError = listed?.error ?? current?.error;
  const rawFixed = isRaw && !dirty && listed !== undefined && !listed.error;

  // A link problem the live check already lists is not shown twice.
  const reported = problems.filter((p) => p.line === undefined || !issues.some((i) => i.line === p.line));
  const flagged = reported.length + issues.length;
  const words = (text.match(/[\u0E00-\u0E7F]{5}|[^\s\u0E00-\u0E7F]+/g) ?? []).length;
  const status = saving ? 'กำลังบันทึก…' : dirty ? 'ยังไม่บันทึก' : savedAt ? 'บันทึกแล้ว' : '';
  const pending = git ? git.changes.length || (git.ahead > 0 ? `↑${git.ahead}` : 0) : 0;

  return (
    <div className="flex h-dvh flex-col bg-page text-ink">
      {/* Top bar: wraps onto a second row on narrow screens instead of pushing buttons off the edge. */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-card px-3 py-1.5">
        <a href="/" className="flex items-center gap-2 px-2 font-extrabold" title="ไปหน้าเว็บ">
          <img src="/logo.webp" alt="" className="size-7 rounded-md" />
          <span className="max-lg:hidden">
            Pwn<span className="text-primary">ArEalm</span> <span className="font-normal text-muted max-2xl:hidden">Editor</span>
          </span>
        </a>
        <nav className="flex items-center gap-1">
          {TABS.map(([id, Icon, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              title={label}
              aria-current={tab === id ? 'page' : undefined}
              className={`btn-ghost !px-2.5 !py-1.5 ${tab === id ? '!bg-primary-soft !text-primary-strong' : ''}`}
            >
              <Icon size={16} /> <span className="max-[1399px]:hidden">{label}</span>
              {((id === 'sections' && sectionsDirty) || (id === 'glossary' && glossaryDirty) || (id === 'settings' && settingsDirty)) && (
                <span className="size-1.5 rounded-full bg-amber-500" title="ยังไม่บันทึก" />
              )}
            </button>
          ))}
        </nav>
        <button className="btn-primary !px-3 !py-1.5" onClick={() => openNew('post')} title="เขียนใหม่">
          <Plus size={16} /> <span className="max-lg:hidden">เขียนใหม่</span>
        </button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-sm">
          {conflict ? (
            <button className={`rounded-lg bg-red-500/15 px-2 py-1 font-bold ${errorText}`} onClick={() => setConflict({ shown: true })}>
              ไฟล์ถูกแก้จากที่อื่น
            </button>
          ) : (
            status && (
              <span className={dirty ? warnText : 'text-muted'}>
                {saving && <Loader2 size={14} className="mr-1 inline animate-spin" />}
                {status}
              </span>
            )
          )}
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-primary-soft">
            <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} />
            Autosave
          </label>
          <button className="btn-ghost !px-2.5 !py-1.5" onClick={save} disabled={!current || tab !== 'content'} title="บันทึก (Ctrl+S)">
            <Save size={16} /> <span className="max-lg:hidden">บันทึก</span>
          </button>
          {/* The preview pane only exists from `lg` up. */}
          <button className="btn-ghost !px-2.5 !py-1.5 max-lg:hidden" onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? <EyeOff size={16} /> : <Eye size={16} />} Preview
          </button>
          <button className="btn-primary !px-3 !py-1.5" onClick={() => setDialog('publish')}>
            <Rocket size={16} /> Publish
            {pending !== 0 && <span className="rounded-md bg-black/20 px-1.5 text-xs font-bold">{pending}</span>}
          </button>
        </div>
      </header>

      <SettingsPanel active={tab === 'settings'} notify={notify} onSaved={refreshGit} onDirty={setSettingsDirty} />
      <SectionsPanel
        active={tab === 'sections'}
        sections={sections}
        entries={entries}
        notify={notify}
        onSaved={() => act(async () => {})}
        onDirty={setSectionsDirty}
      />
      <GlossaryPanel
        active={tab === 'glossary'}
        entries={entries}
        unsavedElsewhere={[dirty && 'เรื่องที่เปิดอยู่', sectionsDirty && 'Sections', settingsDirty && 'ตั้งค่าเว็บ'].filter(Boolean).join(', ')}
        notify={notify}
        onSaved={refreshGit}
        onDirty={setGlossaryDirty}
      />
      {tab === 'media' && <MediaPanel notify={notify} onChanged={() => act(async () => {})} />}
      {tab === 'problems' && <ProblemsPanel notify={notify} onOpen={openProblem} />}

      <div className={`min-h-0 flex-1 ${tab === 'content' ? 'flex' : 'hidden'}`}>
        <EntryList
          className={current && !showList ? 'max-md:hidden' : ''}
          entries={entries}
          sections={sections}
          current={current?.path}
          filter={filter}
          setFilter={setFilter}
          onOpen={open}
          onNew={openNew}
          onReorder={reorder}
          onMoveToSection={moveToSection}
        />

        {current ? (
          <main className={`flex min-w-0 flex-1 flex-col ${showList ? 'max-md:hidden' : ''}`}>
            <div className="relative flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-card px-3 py-2 text-sm sm:px-4">
              <button className="icon-btn !size-8 md:hidden" onClick={() => setShowList(true)} title="รายการบทความ">
                <PanelLeft size={15} />
              </button>
              <span className="min-w-24 flex-1 basis-40 truncate font-mono text-muted">{current.path}</span>
              <a href={current.url} target="_blank" rel="noreferrer" className="icon-btn !size-8" title="เปิดในแท็บใหม่">
                <ExternalLink size={15} />
              </a>
              {flagged > 0 && (
                <button
                  className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${
                    reported.some((p) => p.level === 'error') ? `bg-red-500/15 ${errorText}` : `bg-amber-500/15 ${warnText}`
                  }`}
                  onClick={() => setShowIssues((v) => !v)}
                  aria-expanded={showIssues}
                  title="สิ่งที่ทำให้ build พัง และลิงก์หรือรูปที่จะใช้ไม่ได้บนเว็บจริง"
                >
                  <TriangleAlert size={14} /> {flagged} จุดต้องแก้
                </button>
              )}
              <span className="shrink-0 text-xs text-muted">{words.toLocaleString()} คำ</span>
              <button className="icon-btn !size-8" onClick={() => setMoving(true)} title="เปลี่ยน slug / ย้าย section">
                <FolderInput size={15} />
              </button>
              {!isRaw && (
                <>
                  <button className="icon-btn !size-8" onClick={duplicate} title="ทำสำเนา">
                    <Copy size={15} />
                  </button>
                  <button className="btn-ghost !px-2.5 !py-1" onClick={() => setShowMeta((v) => !v)} title="ข้อมูลบทความ" aria-expanded={showMeta}>
                    <Settings2 size={15} /> <span className="max-sm:hidden">ข้อมูลบทความ</span>
                  </button>
                </>
              )}
              <button className="icon-btn !size-8 hover:!text-red-500" onClick={remove} title="ลบ">
                <Trash2 size={15} />
              </button>
              {showIssues && flagged > 0 && (
                // Anchored to the bar, not the chip, so it stays on screen wherever the chip wraps to.
                <ul className="card absolute top-full right-2 z-20 mt-1 max-h-80 w-[min(30rem,calc(100%-1rem))] overflow-y-auto p-2 shadow-xl">
                  {reported.map((p, i) => (
                    <li key={`p${i}`}>
                      <button className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-primary-soft" onClick={() => reveal(p)}>
                        <span className="block font-mono text-xs text-muted">{p.line !== undefined ? `บรรทัด ${p.line}` : (p.field ?? 'frontmatter')}</span>
                        <span className={`block text-xs ${p.level === 'error' ? errorText : warnText}`}>{p.message}</span>
                      </button>
                    </li>
                  ))}
                  {issues.map((issue) => (
                    <li key={issue.index}>
                      <button
                        className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-primary-soft"
                        onClick={() => {
                          setShowIssues(false);
                          jumpTo(issue.index, issue.length);
                        }}
                      >
                        <span className="flex items-baseline gap-2">
                          <span className="shrink-0 font-mono text-xs text-muted">บรรทัด {issue.line}</span>
                          <span className="truncate font-mono text-xs">{issue.target || '(ว่าง)'}</span>
                        </span>
                        <span className={`block text-xs ${warnText}`}>{issue.message}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex min-h-0 flex-1">
              <div className="@container flex min-w-0 flex-1 flex-col overflow-y-auto">
                {isRaw && (
                  <div className="shrink-0 space-y-1 border-b border-line bg-red-500/10 px-4 py-3 text-sm">
                    {rawFixed ? (
                      <p className="flex flex-wrap items-center gap-2">
                        Frontmatter อ่านได้แล้ว
                        <button className="btn-primary !py-1" onClick={() => open(current.path)}>
                          เปิดแบบปกติ
                        </button>
                      </p>
                    ) : (
                      <>
                        <p className={`font-bold ${errorText}`}>Frontmatter ของไฟล์นี้อ่านไม่ได้ จึงเปิดเป็นข้อความทั้งไฟล์ แก้ส่วนระหว่าง --- แล้วบันทึก</p>
                        {rawError && <pre className="font-mono text-xs whitespace-pre-wrap">{rawError}</pre>}
                        <p className="text-xs text-muted">ค่าที่มี : หรือ # ต้องครอบด้วยเครื่องหมายคำพูด เช่น title: "HTB: DevHub"</p>
                      </>
                    )}
                  </div>
                )}
                {showMeta && !isRaw && (
                  <MetaForm
                    entry={current}
                    entries={entries}
                    sections={sections}
                    problems={problems}
                    setField={setField}
                    requestUpload={requestUpload}
                    pickImage={pickImage}
                  />
                )}
                <MarkdownEditor
                  key={loads}
                  textarea={textarea}
                  value={text}
                  onChange={setText}
                  notify={notify}
                  requestUpload={requestUpload}
                  pickImage={pickImage}
                />
              </div>
              {showPreview && !isRaw && (
                <div className="w-1/2 shrink-0 border-l border-line bg-page max-lg:hidden">
                  <iframe ref={frame} key={current.url} src={current.url} title="Preview" className="size-full" onLoad={onPreviewLoad} />
                </div>
              )}
            </div>
          </main>
        ) : (
          <Welcome onNew={() => openNew('post')} />
        )}
      </div>

      {dialog === 'new' && (
        <NewEntryDialog
          sections={sections}
          initial={newKind}
          onClose={() => setDialog(null)}
          onCreated={async (path) => {
            setDialog(null);
            await refreshList();
            // `open` saves or asks first when the entry on screen still has unsaved text.
            open(path);
          }}
        />
      )}
      {moving && current && (
        <MoveDialog
          entry={current}
          sections={sections}
          onClose={() => setMoving(false)}
          onMove={async (patch, rewriteLinks) => {
            if (await move(current, patch, rewriteLinks)) setMoving(false);
          }}
        />
      )}
      {uploading && (
        <UploadDialog
          request={uploading}
          notify={notify}
          onDone={(uploaded) => {
            setUploading(null);
            if (uploaded.length) refreshGit();
            uploading.resolve(uploaded);
          }}
        />
      )}
      {picking && (
        <MediaPicker
          prefer={mediaDir}
          notify={notify}
          onClose={() => setPicking(null)}
          onPick={(url) => {
            setPicking(null);
            picking(url);
          }}
        />
      )}
      {dialog === 'publish' && (
        <PublishDialog git={git} unsaved={unsaved} onClose={() => setDialog(null)} onRefresh={refreshGit} onOpen={openProblem} />
      )}
      {conflict?.shown && current && (
        <Modal title="ไฟล์นี้ถูกแก้จากที่อื่น" onClose={() => setConflict({ shown: false })}>
          <div className="space-y-4 text-sm">
            <p>
              <span className="font-mono break-all">{current.path}</span> บนดิสก์เปลี่ยนไปหลังจากเปิดไว้ (git pull, โปรแกรมอื่น หรืออีกแท็บ) จึงยังไม่ได้บันทึก
              ข้อความที่พิมพ์ไว้ยังอยู่ครบจนกว่าจะเลือก
            </p>
            <ul className="list-inside list-disc space-y-1 text-xs text-muted">
              <li>โหลดของใหม่: ทิ้งสิ่งที่พิมพ์ไว้ในหน้านี้ แล้วเปิดไฟล์ตามที่อยู่บนดิสก์</li>
              <li>ทับด้วยของฉัน: บันทึกสิ่งที่พิมพ์ไว้ทับลงไป เวอร์ชันบนดิสก์จะถูกเก็บไว้ในถังขยะ</li>
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                className="btn-ghost border border-line"
                disabled={saving}
                onClick={() => read(current.path).then(show, (e: Error) => notify(e.message, true))}
              >
                โหลดของใหม่
              </button>
              <button className="btn-primary" disabled={saving} onClick={() => exclusive(() => write(true))}>
                ทับด้วยของฉัน
              </button>
            </div>
          </div>
        </Modal>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed right-4 bottom-4 z-50 max-w-[min(28rem,calc(100vw-2rem))] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap shadow-xl ${
            toast.error ? 'bg-red-600 text-white' : 'bg-card border border-line'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Entry list
 * ------------------------------------------------------------------------- */

function EntryList(props: {
  className: string;
  entries: ListedEntry[];
  sections: SectionDef[];
  current?: string;
  filter: string;
  setFilter: (v: string) => void;
  onOpen: (path: string) => void;
  onNew: (kind: Kind, section?: string) => void;
  onReorder: (paths: string[], clear?: boolean) => void;
  onMoveToSection: (path: string, section: string) => void;
}) {
  const { className, entries, sections, current, filter, setFilter, onOpen, onNew, onReorder, onMoveToSection } = props;
  const [show, setShow] = useState<'all' | 'draft' | 'live'>('all');
  // Dragging: which entry is held, and the row it is hovering over.
  const [drag, setDrag] = useState<ListedEntry | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const filtering = filter !== '' || show !== 'all';

  const match = (e: ListedEntry) =>
    (!filter || `${str(e.frontmatter.title)} ${e.id}`.toLowerCase().includes(filter.toLowerCase())) &&
    (show === 'all' || (show === 'draft') === (e.frontmatter.draft === true));

  const posts = entries.filter((e) => e.kind === 'post').sort(byPostOrder);
  const postsOrdered = posts.some((e) => e.frontmatter.order !== undefined);

  // Every section from sections.yaml is listed, even when empty, so lessons can be dropped into it.
  const groups = useMemo(() => {
    const known = [...sections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((s) => ({ id: s.id, title: s.title }));
    const extra = [...new Set(entries.filter((e) => e.kind === 'lesson').map((e) => sectionOf(e.id)))]
      .filter((id) => !known.some((s) => s.id === id))
      .map((id) => ({ id, title: `${id} (ยังไม่อยู่ใน Sections)` }));
    return [...known, ...extra].map((s) => ({
      ...s,
      items: entries
        .filter((e) => e.kind === 'lesson' && sectionOf(e.id) === s.id)
        .sort((a, b) => Number(a.frontmatter.order ?? 0) - Number(b.frontmatter.order ?? 0)),
    }));
  }, [entries, sections]);

  /** Drop the held entry onto `target` inside `list` (its full, unfiltered sibling list). */
  const dropOn = (list: ListedEntry[], target: ListedEntry) => {
    if (!drag || drag.path === target.path || drag.kind !== target.kind) return;
    if (drag.kind === 'lesson' && sectionOf(drag.id) !== sectionOf(target.id)) {
      // Different section: move the file. Its place inside the new section is then set by dragging again.
      onMoveToSection(drag.path, sectionOf(target.id));
      return;
    }
    // By path: a list refresh during the drag replaces every entry object, so the held one is no longer in `list`.
    const from = list.findIndex((e) => e.path === drag.path);
    const to = list.findIndex((e) => e.path === target.path);
    if (from !== -1 && to !== -1) onReorder(moveItem(list, from, to).map((e) => e.path));
  };
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };

  const item = (list: ListedEntry[]) => (e: ListedEntry) =>
    match(e) && (
      <li
        key={e.path}
        draggable={!filtering}
        onDragStart={(ev) => {
          ev.dataTransfer.effectAllowed = 'move';
          setDrag(e);
        }}
        onDragEnd={endDrag}
        // Both stop here: the section around the row handles drops too, and would move the lesson a second time.
        onDragOver={(ev) => {
          if (!drag || drag.kind !== e.kind) return;
          ev.preventDefault();
          ev.stopPropagation();
          setOver(e.path);
        }}
        onDrop={(ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          dropOn(list, e);
          endDrag();
        }}
        className={`group flex items-center rounded-lg ${over === e.path && drag?.path !== e.path ? 'shadow-[0_-2px_0_var(--primary)]' : ''} ${
          drag?.path === e.path ? 'opacity-40' : ''
        }`}
      >
        {!filtering && <GripVertical size={14} className="shrink-0 cursor-grab text-muted opacity-0 group-hover:opacity-100" />}
        <button
          onClick={() => onOpen(e.path)}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-primary-soft ${
            current === e.path ? 'bg-primary-soft font-bold text-primary-strong' : ''
          }`}
        >
          {str(e.frontmatter.cover) && <img src={str(e.frontmatter.cover)} alt="" className="size-6 shrink-0 rounded object-cover" />}
          <span className="min-w-0 flex-1 truncate">{str(e.frontmatter.title) || e.id}</span>
          {e.error && (
            <span className={`shrink-0 ${errorText}`} title={`Frontmatter อ่านไม่ได้: ${e.error}`}>
              <TriangleAlert size={14} />
            </span>
          )}
          {e.frontmatter.draft === true && <span className="chip !px-1.5 !text-[10px]">draft</span>}
        </button>
      </li>
    );

  const heading = 'flex items-center gap-1.5 px-2 pt-2 pb-1 text-xs font-bold tracking-wider text-muted uppercase';
  const addBtn = 'icon-btn ml-auto !size-6';

  return (
    <nav className={`flex w-full shrink-0 flex-col border-r border-line bg-card md:w-64 xl:w-80 ${className}`}>
      <div className="space-y-2 p-3">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="ค้นหาบทความ…"
          className="w-full rounded-lg border border-line bg-page px-3 py-1.5 text-sm outline-none focus:border-primary"
        />
        <div className="flex gap-1 text-xs">
          {(
            [
              ['all', 'ทั้งหมด'],
              ['live', 'ขึ้นเว็บแล้ว'],
              ['draft', 'Draft'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} onClick={() => setShow(id)} className={`rounded-md px-2 py-1 ${show === id ? 'bg-primary-soft font-bold text-primary-strong' : 'text-muted hover:bg-page'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <p className={heading}>
          <Newspaper size={13} /> Blog
          {postsOrdered && (
            <button className="ml-2 font-normal normal-case underline" onClick={() => onReorder(posts.map((p) => p.path), true)} title="ล้างลำดับที่ลากไว้">
              เรียงตามวันที่
            </button>
          )}
          <button className={addBtn} onClick={() => onNew('post')} title="เขียน Blog ใหม่">
            <Plus size={14} />
          </button>
        </p>
        <ul>{posts.map(item(posts))}</ul>
        <p className={`${heading} mt-3`}>
          <BookOpen size={13} /> Pwnbook
        </p>
        {groups.map((g) => (
          <div
            key={g.id}
            className={`mb-2 rounded-lg ${over === `section:${g.id}` ? 'outline-2 outline-primary' : ''}`}
            // An empty section (or its header) accepts a lesson dragged from elsewhere.
            onDragOver={(ev) => {
              if (drag?.kind !== 'lesson' || sectionOf(drag.id) === g.id) return;
              ev.preventDefault();
              setOver(`section:${g.id}`);
            }}
            onDrop={(ev) => {
              if (drag?.kind !== 'lesson' || sectionOf(drag.id) === g.id) return;
              ev.preventDefault();
              onMoveToSection(drag.path, g.id);
              endDrag();
            }}
          >
            <p className="flex items-center px-2 py-1 text-xs font-medium text-primary-strong">
              <span className="truncate">{g.title}</span>
              <button className={addBtn} onClick={() => onNew('lesson', g.id)} title="เพิ่มบทเรียนใน section นี้">
                <Plus size={14} />
              </button>
            </p>
            <ul className="border-l-2 border-line pl-1">
              {g.items.map(item(g.items))}
              {g.items.length === 0 && <li className="px-2 py-1 text-xs text-muted">ยังไม่มีบท ลากบทเรียนมาวางได้</li>}
            </ul>
          </div>
        ))}
        {!filtering && <p className="mt-3 px-2 text-xs text-muted">ลากเพื่อเรียงลำดับ หรือย้ายบทเรียนข้าม section</p>}
      </div>
    </nav>
  );
}

function Welcome({ onNew }: { onNew: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 max-md:hidden">
      <div className="card max-w-md p-8 text-center">
        <img src="/logo.webp" alt="" className="mx-auto mb-4 size-16 rounded-xl" />
        <p className="text-xl font-bold">เลือกบทความทางซ้าย หรือเริ่มเขียนเรื่องใหม่</p>
        <p className="mt-2 text-sm text-muted">
          วางรูปด้วย Ctrl+V หรือลากไฟล์มาวางในช่องเขียนได้เลย เขียนเสร็จกด Publish เพื่อขึ้นเว็บ
        </p>
        <button className="btn-primary mt-6" onClick={onNew}>
          <Plus size={16} /> เขียนใหม่
        </button>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Frontmatter form
 * ------------------------------------------------------------------------- */


function MetaForm(props: {
  entry: OpenEntry;
  entries: ListedEntry[];
  sections: SectionDef[];
  problems: Problem[];
  setField: (key: string, value: unknown) => void;
  requestUpload: RequestUpload;
  pickImage: PickImage;
}) {
  const { entry, entries, problems, setField, requestUpload, pickImage } = props;
  const fm = entry.frontmatter;
  /** What the last save reported for a field, nested ones (`credit.url`) included. */
  const problemOf = (key: string) =>
    problems
      .filter((p) => p.field === key || p.field?.startsWith(`${key}.`))
      .map((p) => p.message)
      .join(' · ');
  // What the site falls back to when these two fields are left empty.
  const autoDescription = useMemo(() => excerpt(entry.body), [entry.body]);
  const autoImage = useMemo(() => firstImage(entry.body), [entry.body]);
  const shareImage = str(fm.cover) || autoImage || '/logo.webp';
  const isPost = entry.kind === 'post';
  const downloads = (fm.downloads as { name: string; url: string }[] | undefined) ?? [];
  const credit = (fm.credit as { title?: string; url?: string; author?: string } | undefined) ?? {};
  const authorOf = (value: unknown): { name?: string; url?: string } =>
    typeof value === 'string' ? { name: value } : ((value as { name?: string; url?: string } | undefined) ?? {});
  const author = authorOf(fm.author);
  /** Guests named on other pages, so the second lesson by the same person is one pick, link included. */
  const guests = useMemo(() => {
    const known = new Map<string, string | undefined>();
    for (const e of entries) {
      const { name, url } = authorOf(e.frontmatter.author);
      if (name && (url || !known.has(name))) known.set(name, url);
    }
    return known;
  }, [entries]);
  const [tagsText, setTagsText] = useState(() => ((fm.tags as string[]) ?? []).join(', '));
  useEffect(() => setTagsText(((fm.tags as string[]) ?? []).join(', ')), [entry.path]); // eslint-disable-line

  const categories = [...new Set(entries.filter((e) => e.kind === 'post').map((e) => str(e.frontmatter.category)))].filter(Boolean);
  const allTags = [...new Set(entries.flatMap((e) => (e.frontmatter.tags as string[]) ?? []))];

  const pick = (accept: string, then: (r: Uploaded) => void, exact?: boolean) =>
    pickFiles(accept, false, async (files) => {
      const [uploaded] = await requestUpload(files, exact);
      if (uploaded) then(uploaded);
    });

  return (
    // Columns follow the editor pane's width (its `@container`), not the window's: with the preview open the pane is half as wide.
    // `grid-cols-1` is spelled out because an implicit column is as wide as its widest unbreakable content
    // (the share preview's one-line texts), which pushed the whole form past a narrow pane.
    <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-line bg-card/60 p-4 @xl:grid-cols-2">
      <Field label="ชื่อเรื่อง" wide name="title" error={problemOf('title')}>
        <input className={`${inputCls} !text-base font-bold`} value={str(fm.title)} onChange={(e) => setField('title', e.target.value)} />
      </Field>
      <Field label="คำอธิบายสั้น (โชว์ในการ์ดและ Google) · เว้นว่างไว้ = ใช้ย่อหน้าแรกของบทความ" wide name="description" error={problemOf('description')}>
        <input
          className={inputCls}
          value={str(fm.description)}
          placeholder={autoDescription || 'ยังไม่มีย่อหน้าให้ดึงมาใช้'}
          onChange={(e) => setField('description', e.target.value)}
        />
      </Field>

      <DateField
        label={isPost ? 'วันที่โพสต์' : 'วันที่โพสต์ (เว้นว่างได้)'}
        name="date"
        error={problemOf('date')}
        value={fm.date}
        onChange={(day) => setField('date', day)}
      />
      <DateField
        label="อัปเดตล่าสุด (เว้นว่างได้ · โชว์ใต้ชื่อเรื่อง)"
        name="updated"
        error={problemOf('updated')}
        value={fm.updated}
        onChange={(day) => setField('updated', day)}
      />

      {isPost ? (
        <>
          <Field label="หมวดหมู่" wide name="category" error={problemOf('category')}>
            <input list="categories" className={inputCls} value={str(fm.category)} onChange={(e) => setField('category', e.target.value)} />
            <datalist id="categories">
              {['Writeup', 'Article', 'Note', 'News', ...categories].filter((v, i, a) => a.indexOf(v) === i).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={`แท็ก (คั่นด้วย , ) ${allTags.length ? `· มีแล้ว: ${allTags.slice(0, 8).join(', ')}` : ''}`} wide name="tags" error={problemOf('tags')}>
            <input
              className={inputCls}
              value={tagsText}
              onChange={(e) => {
                setTagsText(e.target.value);
                setField('tags', e.target.value.split(',').map((t) => t.trim()).filter(Boolean));
              }}
            />
          </Field>
        </>
      ) : (
        <p className="text-xs text-muted @xl:col-span-2">
          Section: <b>{props.sections.find((s) => s.id === sectionOf(entry.id))?.title ?? sectionOf(entry.id)}</b> · จัดลำดับหรือย้าย section ได้โดยลากในรายการทางซ้าย
        </p>
      )}

      <Field
        label={`รูปปก (${isPost ? 'โชว์บนหัวบทความ ในการ์ด และตอนแชร์ลิงก์' : 'โชว์ในรายการ Pwnbook และตอนแชร์ลิงก์ ไม่โชว์ในหน้าบทเรียน'}) · เว้นว่างไว้ = ใช้รูปแรกของบทความ`}
        wide
        name="cover"
        error={problemOf('cover')}
      >
        <div className="flex flex-wrap gap-2">
          <input
            className={`${inputCls} !w-auto min-w-40 flex-1`}
            value={str(fm.cover)}
            placeholder={autoImage ? `อัตโนมัติ: ${autoImage}` : '/images/...'}
            onChange={(e) => setField('cover', e.target.value)}
          />
          <button type="button" className="btn-ghost shrink-0 border border-line !py-1" onClick={() => pickImage((url) => setField('cover', url))}>
            <Images size={15} /> เลือกรูป
          </button>
          <button type="button" className="btn-ghost shrink-0 border border-line !py-1" onClick={() => pick('image/*', (r) => setField('cover', r.url))}>
            <ImagePlus size={15} /> อัปโหลด
          </button>
          {str(fm.cover) && (
            <button type="button" className="icon-btn !size-8 shrink-0" title="เอารูปปกออก" onClick={() => setField('cover', '')}>
              <X size={15} />
            </button>
          )}
        </div>
      </Field>

      <div className="@xl:col-span-2">
        <p className="mb-1 text-xs font-bold text-muted">ตัวอย่างตอนแชร์ลิงก์ / ในการ์ดบนเว็บ</p>
        <div className="flex max-w-xl overflow-hidden rounded-xl border border-line bg-page">
          <img src={shareImage} alt="" className="h-24 w-40 shrink-0 bg-black object-cover" />
          <div className="min-w-0 flex-1 px-3 py-2">
            <p className="truncate text-xs text-muted">{new URL(entry.url, import.meta.env.SITE).href.replace(/^https?:\/\//, '')}</p>
            <p className="truncate text-sm font-bold">
              {str(fm.title) || '(ยังไม่มีชื่อเรื่อง)'} | {site.title}
            </p>
            <p className="line-clamp-2 text-xs text-muted">{str(fm.description).trim() || autoDescription || site.description}</p>
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">
          คำอธิบาย: {str(fm.description).trim() ? 'ที่พิมพ์เอง' : autoDescription ? 'ย่อหน้าแรก (อัตโนมัติ)' : 'คำอธิบายของเว็บ'} · รูป:{' '}
          {str(fm.cover) ? 'รูปปก' : autoImage ? 'รูปแรกในบทความ (อัตโนมัติ)' : 'โลโก้เว็บ'}
        </p>
      </div>

      <Field label="ไฟล์โจทย์ให้ดาวน์โหลด" wide name="downloads" error={problemOf('downloads')}>
        <div className="space-y-1.5">
          {downloads.map((d, i) => (
            <div key={i} className="flex gap-2">
              <input className={inputCls} value={d.name} onChange={(e) => setField('downloads', downloads.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className={`${inputCls} font-mono`} value={d.url} onChange={(e) => setField('downloads', downloads.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <button type="button" className="icon-btn !size-8 shrink-0" onClick={() => setField('downloads', downloads.filter((_, j) => j !== i))}>
                <X size={15} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn-ghost border border-dashed border-line !py-1"
            onClick={() => pick('', (r) => setField('downloads', [...downloads, { name: r.name, url: r.url }]), true)}
          >
            <FileUp size={15} /> เพิ่มไฟล์ (.zip, binary, ...)
          </button>
        </div>
      </Field>

      <Field label={`ผู้เขียน · เว้นว่างไว้ = ${site.author.name} (เจ้าของเว็บ)`} wide name="author" error={problemOf('author')}>
        <div className="grid grid-cols-1 gap-2 @xl:grid-cols-2">
          <input
            className={inputCls}
            aria-label="ชื่อผู้เขียน"
            placeholder={site.author.name}
            list="guests"
            value={str(author.name)}
            onChange={(e) => {
              const name = e.target.value;
              // Picking someone already named elsewhere brings their link along.
              setField('author', { name, url: guests.get(name) ?? author.url });
            }}
          />
          <input
            className={inputCls}
            aria-label="ลิงก์ของผู้เขียน"
            placeholder="ลิงก์โปรไฟล์ เช่น https://github.com/... (ไม่ใส่ก็ได้)"
            value={str(author.url)}
            onChange={(e) => setField('author', { ...author, url: e.target.value })}
          />
          <datalist id="guests">
            {[...guests.keys()].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
      </Field>

      <details className="@xl:col-span-2" open={Boolean(credit.url) || Boolean(problemOf('credit'))} data-field="credit">
        <summary className="cursor-pointer text-xs font-bold text-muted">อ้างอิง/แปลจาก (เช่น PAWNYABLE)</summary>
        {problemOf('credit') && <p className={`mt-1 text-xs ${errorText}`}>{problemOf('credit')}</p>}
        <div className="mt-2 grid grid-cols-1 gap-2 @xl:grid-cols-3">
          <input className={inputCls} placeholder="ชื่อแหล่งที่มา" value={str(credit.title)} onChange={(e) => setField('credit', { ...credit, title: e.target.value })} />
          <input className={inputCls} placeholder="https://pawnyable.cafe/..." value={str(credit.url)} onChange={(e) => setField('credit', { ...credit, url: e.target.value })} />
          <input className={inputCls} placeholder="ผู้เขียน" value={str(credit.author)} onChange={(e) => setField('credit', { ...credit, author: e.target.value })} />
        </div>
        <button
          type="button"
          className="chip mt-2"
          onClick={() => setField('credit', { title: 'PAWNYABLE!', url: 'https://pawnyable.cafe/', author: 'ptr-yudai' })}
        >
          ใส่เครดิต PAWNYABLE
        </button>
      </details>

      <label className="flex items-center gap-2 text-sm @xl:col-span-2">
        <input type="checkbox" checked={fm.draft === true} onChange={(e) => setField('draft', e.target.checked)} />
        <span>
          <b>Draft</b>: ยังไม่ขึ้นเว็บจริง (เห็นเฉพาะตอนเขียนในเครื่อง)
        </span>
      </label>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Markdown editor
 * ------------------------------------------------------------------------- */

function MarkdownEditor(props: {
  textarea: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (v: string) => void;
  notify: Notify;
  requestUpload: RequestUpload;
  pickImage: PickImage;
}) {
  const { textarea: ref, value, onChange, notify, requestUpload, pickImage } = props;
  const [dragging, setDragging] = useState(false);
  // Tab indents here, which would leave the keyboard no way out of the textarea: Esc lets the next Tab move on.
  const leaving = useRef(false);

  /**
   * Every edit the toolbar, Tab and the converter make goes through here, and through execCommand,
   * so it lands on the browser's undo stack like typing does and Ctrl+Z takes it back.
   */
  const replaceSelection = (text: string, selectFrom?: number, selectTo?: number) => {
    const ta = ref.current!;
    ta.focus();
    const start = ta.selectionStart;
    // insertText refuses an empty string in some browsers; deleting the selection is the same edit.
    const done = text ? document.execCommand('insertText', false, text) : ta.selectionEnd === start || document.execCommand('delete');
    if (!done) {
      ta.setRangeText(text, start, ta.selectionEnd, 'end');
      onChange(ta.value);
    }
    if (selectFrom !== undefined) ta.setSelectionRange(start + selectFrom, start + (selectTo ?? selectFrom));
  };

  // lastIndexOf clamps a negative start to 0, which would find a newline that is the very first character.
  const lineStartOf = (text: string, at: number) => (at === 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1);

  const wrap = (before: string, after: string, placeholder: string) => {
    const ta = ref.current!;
    const selected = ta.value.slice(ta.selectionStart, ta.selectionEnd) || placeholder;
    replaceSelection(before + selected + after, before.length, before.length + selected.length);
  };

  const linePrefix = (prefix: string) => {
    const ta = ref.current!;
    const lineStart = lineStartOf(ta.value, ta.selectionStart);
    const lineEnd = ta.value.indexOf('\n', ta.selectionEnd);
    ta.setSelectionRange(lineStart, lineEnd === -1 ? ta.value.length : lineEnd);
    const lines = ta.value.slice(ta.selectionStart, ta.selectionEnd).split('\n');
    replaceSelection(lines.map((l, i) => prefix.replace('1.', `${i + 1}.`) + l).join('\n'));
  };

  /** Tab indents the selected lines and Shift+Tab outdents them. With nothing selected, Tab types two spaces. */
  const indent = (outdent: boolean) => {
    const ta = ref.current!;
    const { selectionStart: from, selectionEnd: to, value: text } = ta;
    if (from === to && !outdent) return replaceSelection('  ');
    const start = lineStartOf(text, from);
    // A selection that stops at the start of a line does not take that line with it.
    const stop = text.indexOf('\n', to > from && text[to - 1] === '\n' ? to - 1 : to);
    const end = stop === -1 ? text.length : stop;
    const before = text.slice(start, end);
    const after = before
      .split('\n')
      .map((line) => (outdent ? line.replace(/^(?: {1,2}|\t)/, '') : line && `  ${line}`))
      .join('\n');
    if (after === before) return;
    ta.setSelectionRange(start, end);
    replaceSelection(after);
    if (from === to) {
      const caret = Math.max(start, from - (before.length - after.length));
      ta.setSelectionRange(caret, caret);
    } else ta.setSelectionRange(start, start + after.length);
  };

  const block = (text: string, selectFrom: number, selectTo = selectFrom) => {
    const ta = ref.current!;
    const at = ta.selectionStart;
    const lineStart = lineStartOf(ta.value, at);
    // A block needs a blank line above it: `---` right under a paragraph would turn that paragraph into a heading.
    const underText = lineStart > 0 && ta.value.slice(lineStartOf(ta.value, lineStart - 1), lineStart - 1).trim() !== '';
    const lead = at > lineStart ? '\n\n' : underText ? '\n' : '';
    replaceSelection(lead + text, lead.length + selectFrom, lead.length + selectTo);
  };

  const insertTemplate = (template: BlockTemplate) => {
    const at = template.text.indexOf(template.select);
    block(template.text, at, at + template.select.length);
  };

  /** Turn the selected terminal text into the block that shows it best, e.g. a gdb dump into a memory diagram. */
  const convertSelection = () => {
    const ta = ref.current!;
    const { selectionStart: from, selectionEnd: to, value: text } = ta;
    if (from === to) return notify('เลือกข้อความที่จะแปลงก่อน', true);
    const selected = text.slice(from, to);
    const found = convertDump(selected);
    if (!found) return notify('แปลงไม่ได้ ไม่รู้จักรูปแบบนี้ หรือเป็น block อยู่แล้ว', true);
    // A fence has to sit on lines of its own.
    const lead = from > 0 && text[from - 1] !== '\n' ? '\n\n' : '';
    const tail = selected.endsWith('\n') || (to < text.length && text[to] !== '\n') ? '\n' : '';
    replaceSelection(lead + found.markdown + tail, lead.length, lead.length + found.markdown.length);
    notify(`แปลงเป็น ${found.kind} แล้ว`);
  };

  const altOf = (url: string) => url.slice(url.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '').replace(/-/g, ' ');
  const insertImage = (url: string, caption = '') =>
    replaceSelection(`![${altOf(url)}](${url}${caption ? ` "${caption.replace(/"/g, "'")}"` : ''})\n`);

  const insertFiles = async (files: File[], exact?: boolean) => {
    for (const { url, name, isImage, caption } of await requestUpload(files, exact)) {
      if (isImage) insertImage(url, caption);
      else replaceSelection(`[📦 ${name}](${url})`);
    }
  };

  const tools: { icon: typeof Bold; title: string; run: () => void }[][] = [
    [
      { icon: Heading2, title: 'หัวข้อใหญ่ (##)', run: () => linePrefix('## ') },
      { icon: Heading3, title: 'หัวข้อย่อย (###)', run: () => linePrefix('### ') },
      { icon: Bold, title: 'ตัวหนา (Ctrl+B)', run: () => wrap('**', '**', 'ตัวหนา') },
      { icon: Italic, title: 'ตัวเอียง (Ctrl+I)', run: () => wrap('*', '*', 'ตัวเอียง') },
      { icon: Code, title: 'โค้ดในบรรทัด', run: () => wrap('`', '`', 'code') },
      { icon: LinkIcon, title: 'ลิงก์ (Ctrl+K)', run: () => wrap('[', '](https://)', 'ข้อความ') },
    ],
    [
      { icon: List, title: 'รายการ', run: () => linePrefix('- ') },
      { icon: ListOrdered, title: 'รายการมีลำดับ', run: () => linePrefix('1. ') },
      { icon: Quote, title: 'อ้างอิง', run: () => linePrefix('> ') },
      { icon: Minus, title: 'เส้นคั่น', run: () => block('---\n\n', 5) },
      { icon: Table, title: 'ตาราง', run: () => block('| หัวข้อ | หัวข้อ |\n| --- | --- |\n| ข้อมูล | ข้อมูล |\n', 2) },
    ],
    [
      { icon: FileCode, title: 'Code block', run: () => block('```c\n\n```\n', 5) },
      { icon: MessageSquareWarning, title: 'กล่องข้อความ (Note/Tip/Warning)', run: () => block('> [!TIP]\n> ', 11) },
      { icon: MemoryStick, title: 'Memory แบบขยับได้ (stack / byte ทีละขั้น)', run: () => block(MEMORY_TEMPLATE, 17) },
    ],
    [
      { icon: ImagePlus, title: 'อัปโหลดรูป (หรือ Ctrl+V / ลากมาวาง)', run: () => pickFiles('image/*', true, insertFiles) },
      { icon: Images, title: 'ใส่รูปที่อัปโหลดไว้แล้ว', run: () => pickImage(insertImage) },
      { icon: FileUp, title: 'แนบไฟล์', run: () => pickFiles('', true, (files) => insertFiles(files, true)) },
    ],
  ];

  return (
    <div
      className="relative flex min-h-[60vh] flex-1 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        insertFiles([...e.dataTransfer.files]);
      }}
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-line bg-card px-2 py-1.5">
        {tools.map((group, gi) => (
          <div key={gi} className="flex items-center gap-0.5 border-r border-line pr-1 last:border-0">
            {group.map((t) => (
              <button key={t.title} type="button" title={t.title} onClick={t.run} className="icon-btn !size-8">
                <t.icon size={16} />
              </button>
            ))}
          </div>
        ))}
        <BlockMenu onInsert={insertTemplate} onConvert={convertSelection} />
        <a
          className="ml-auto flex items-center gap-1 px-2 text-xs text-muted hover:text-primary-strong"
          href="https://www.markdownguide.org/cheat-sheet/"
          target="_blank"
          rel="noreferrer"
        >
          Markdown cheat sheet
        </a>
      </div>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        onPaste={(e) => {
          const files = [...e.clipboardData.files];
          if (files.length) {
            e.preventDefault();
            insertFiles(files);
          }
        }}
        onKeyDown={(e) => {
          const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
          const escaped = leaving.current;
          leaving.current = e.key === 'Escape';
          // Physical keys: with the Thai layout on, `e.key` is a Thai letter and the shortcut would never match.
          if (mod && e.code === 'KeyB') (e.preventDefault(), wrap('**', '**', 'ตัวหนา'));
          else if (mod && e.code === 'KeyI') (e.preventDefault(), wrap('*', '*', 'ตัวเอียง'));
          else if (mod && e.code === 'KeyK') (e.preventDefault(), wrap('[', '](https://)', 'ข้อความ'));
          else if (e.key === 'Tab' && !mod && !e.altKey && !escaped) (e.preventDefault(), indent(e.shiftKey));
        }}
        className="w-full flex-1 resize-none bg-transparent p-4 font-mono text-[0.9rem] leading-7 outline-none [font-variant-ligatures:none] sm:p-5"
        aria-label="เนื้อหา Markdown (Tab ย่อหน้า กด Esc แล้ว Tab เพื่อออกจากช่องนี้)"
        placeholder="เขียน Markdown ตรงนี้… วางรูปด้วย Ctrl+V ได้เลย"
      />
      {dragging && (
        <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary-soft/70 text-lg font-bold text-primary-strong">
          วางไฟล์ตรงนี้เพื่ออัปโหลด
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Dialogs
 * ------------------------------------------------------------------------- */

function MoveDialog(props: {
  entry: OpenEntry;
  sections: SectionDef[];
  onClose: () => void;
  onMove: (patch: MovePatch, rewriteLinks: boolean) => void;
}) {
  const { entry, sections, onClose, onMove } = props;
  const [slug, setSlug] = useState(entry.id.slice(entry.id.lastIndexOf('/') + 1));
  const [section, setSection] = useState(sectionOf(entry.id));
  const [rewriteLinks, setRewriteLinks] = useState(true);
  const isLesson = entry.kind === 'lesson';
  return (
    <Modal title="เปลี่ยน slug / ย้าย section" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Slug (ชื่อไฟล์และ URL)">
          <input className={`${inputCls} font-mono`} value={slug} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        {isLesson && (
          <Field label="Section">
            <select className={inputCls} value={section} onChange={(e) => setSection(e.target.value)}>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.id})
                </option>
              ))}
            </select>
          </Field>
        )}
        <p className="font-mono text-xs break-all text-muted">→ {isLesson ? `/pwnbook/${section}/${slug}/` : `/blog/${slug}/`}</p>
        <p className={`text-xs ${warnText}`}>URL จะเปลี่ยน ถ้าหน้านี้ขึ้นเว็บแล้ว ระบบจะเพิ่ม redirect จาก URL เก่าให้ใน public/_redirects</p>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={rewriteLinks} onChange={(e) => setRewriteLinks(e.target.checked)} />
          แก้ลิงก์ในเรื่องอื่นที่ชี้มาหน้านี้ให้ด้วย
        </label>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn-primary" onClick={() => onMove(isLesson ? { slug, section } : { slug }, rewriteLinks)}>
            ย้าย
          </button>
        </div>
      </div>
    </Modal>
  );
}

function NewEntryDialog(props: {
  sections: SectionDef[];
  initial: { kind: Kind; section?: string };
  onClose: () => void;
  onCreated: (path: string) => void;
}) {
  const { sections, initial, onClose, onCreated } = props;
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [section, setSection] = useState(initial.section ?? sections[0]?.id ?? '');
  const [error, setError] = useState('');

  const create = async () => {
    setError('');
    try {
      const created = await api<EntryRef>('/entry', json('POST', { kind, title, slug, section }));
      onCreated(created.path);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Modal title="เขียนเรื่องใหม่" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['post', Newspaper, 'Blog', 'บทความ / writeup / โน้ต'],
              ['lesson', BookOpen, 'Pwnbook', 'บทเรียนใน Pwnbook'],
            ] as const
          ).map(([k, Icon, label, hint]) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-xl border-2 p-3 text-left transition ${kind === k ? 'border-primary bg-primary-soft' : 'border-line'}`}
            >
              <Icon size={18} className="mb-1 text-primary" />
              <span className="block font-bold">{label}</span>
              <span className="text-xs text-muted">{hint}</span>
            </button>
          ))}
        </div>
        <Field label="ชื่อเรื่อง">
          <input
            autoFocus
            className={inputCls}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!slugTouched) setSlug(toSlug(e.target.value));
            }}
          />
        </Field>
        <Field label="Slug (ชื่อไฟล์/URL ภาษาอังกฤษ เช่น htb-devhub-writeup)">
          <input
            className={`${inputCls} font-mono`}
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
          />
        </Field>
        {kind === 'lesson' && (
          <Field label="Section">
            <select className={inputCls} value={section} onChange={(e) => setSection(e.target.value)}>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.id})
                </option>
              ))}
            </select>
          </Field>
        )}
        <p className="font-mono text-xs text-muted">
          → {kind === 'post' ? `/blog/${slug || '…'}/` : `/pwnbook/${section}/${slug || '…'}/`}
        </p>
        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn-primary" onClick={create} disabled={!title || !slug}>
            <Plus size={16} /> สร้าง
          </button>
        </div>
      </div>
    </Modal>
  );
}


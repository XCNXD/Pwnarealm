import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Bold,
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
  ArrowDownToLine,
  Layers,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Loader2,
  MessageSquareWarning,
  Minus,
  Newspaper,
  Plus,
  Quote,
  Rocket,
  Save,
  Settings2,
  Table,
  Trash2,
  TriangleAlert,
  Workflow,
  X,
} from 'lucide-react';

import { excerpt, firstImage } from '../lib/summary';
import { site } from '../site.config';
import { MediaPanel, SectionsPanel, SettingsPanel } from './Panels';
import { MediaPicker, UploadDialog, type Uploaded, type UploadRequest } from './Uploads';
import {
  api,
  Field,
  inputCls,
  json,
  Modal,
  moveItem,
  pickFiles,
  str,
  toSlug,
  type EntryRef,
  type Frontmatter,
  type GitChange,
  type Kind,
  type ListedEntry,
  type OpenEntry,
  type SectionDef,
} from './shared';

type Tab = 'content' | 'sections' | 'media' | 'settings';
const TABS = [
  ['content', PenLine, 'เนื้อหา'],
  ['sections', FolderTree, 'Sections'],
  ['media', Images, 'ไฟล์/รูป'],
  ['settings', SlidersHorizontal, 'ตั้งค่าเว็บ'],
] as const;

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

/** A link or image in the open entry that will not work once published (POST /check). */
interface LinkIssue {
  index: number;
  length: number;
  line: number;
  target: string;
  message: string;
}
type RequestUpload = (files: File[]) => Promise<Uploaded[]>;
type PickImage = (then: (url: string) => void) => void;

/* ----------------------------------------------------------------------------
 * App
 * ------------------------------------------------------------------------- */

// Saving a file makes the dev server reload every open page, which would drop the caret here.
// Vite's client skips a reload aimed at another page's .html path, so aim it elsewhere.
import.meta.hot?.on('vite:beforeFullReload', (payload) => {
  payload.path = '/__not-the-editor.html';
});

export default function AdminApp() {
  const [entries, setEntries] = useState<ListedEntry[]>([]);
  const [sections, setSections] = useState<SectionDef[]>([]);
  const [current, setCurrent] = useState<OpenEntry | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [autosave, setAutosave] = useState(() => localStorage.getItem('admin:autosave') !== 'off');
  const [showPreview, setShowPreview] = useState(() => localStorage.getItem('admin:preview') !== 'off');
  const [showMeta, setShowMeta] = useState(true);
  const [dialog, setDialog] = useState<'new' | 'publish' | null>(null);
  const [changes, setChanges] = useState<GitChange[]>([]);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<Tab>('content');
  const [newKind, setNewKind] = useState<{ kind: Kind; section?: string }>({ kind: 'post' });
  const [moving, setMoving] = useState(false);
  const [uploading, setUploading] = useState<UploadRequest | null>(null);
  const [picking, setPicking] = useState<((url: string) => void) | null>(null);
  const [issues, setIssues] = useState<LinkIssue[]>([]);
  const [showIssues, setShowIssues] = useState(false);
  const latest = useRef(current);
  latest.current = current;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const live = useRef<{ url: string; title: string; html: string } | null>(null);
  const scroll = useRef({ url: '', y: 0 });

  const notify = useCallback((text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast(null), error ? 6000 : 2500);
  }, []);

  const refreshList = useCallback(async () => {
    const data = await api<{ entries: ListedEntry[]; sections: SectionDef[] }>('/entries');
    setEntries(data.entries);
    setSections(data.sections);
  }, []);

  const refreshGit = useCallback(async () => {
    try {
      setChanges((await api<{ changes: GitChange[] }>('/git')).changes);
    } catch {
      setChanges([]);
    }
  }, []);

  useEffect(() => {
    refreshList().catch((e: Error) => notify(e.message, true));
    refreshGit();
  }, [refreshList, refreshGit, notify]);

  useEffect(() => localStorage.setItem('admin:autosave', autosave ? 'on' : 'off'), [autosave]);
  useEffect(() => localStorage.setItem('admin:preview', showPreview ? 'on' : 'off'), [showPreview]);

  const open = useCallback(
    async (path: string) => {
      if (dirty && !confirm('ยังไม่ได้บันทึก จะเปิดเรื่องอื่นเลยไหม?')) return;
      try {
        setCurrent(await api<OpenEntry>(`/entry?path=${encodeURIComponent(path)}`));
        setDirty(false);
        setSavedAt(null);
        history.replaceState(null, '', `?path=${encodeURIComponent(path)}`);
      } catch (e) {
        notify((e as Error).message, true);
      }
    },
    [dirty, notify],
  );

  // Reopen the last entry after a page reload.
  useEffect(() => {
    const path = new URLSearchParams(location.search).get('path');
    if (path) open(path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = useCallback(async () => {
    if (!current) return;
    setSaving(true);
    try {
      const { savedAt } = await api<{ savedAt: number }>(
        '/entry',
        json('PUT', { path: current.path, frontmatter: cleanFrontmatter(current.frontmatter), body: current.body }),
      );
      // Keystrokes that landed while the request was in flight still need saving.
      if (latest.current === current) setDirty(false);
      setSavedAt(savedAt);
      refreshList();
      refreshGit();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  }, [current, notify, refreshList, refreshGit]);

  // Put the last live render into the preview page, if it still shows the entry it was made for.
  const paint = useCallback(() => {
    const doc = frame.current?.contentDocument;
    const now = live.current;
    if (!doc || !now || doc.location.pathname !== now.url) return;
    // The article body is the only element both layouts mark for the search index.
    const body = doc.querySelector('[data-pagefind-body]');
    const title = doc.querySelector('h1');
    if (body) body.innerHTML = now.html;
    if (title) title.textContent = now.title;
  }, []);

  // Live preview: render unsaved text with the site's own Markdown pipeline while typing.
  const previewUrl = current?.url;
  const previewPath = current?.path;
  const previewBody = current?.body;
  const previewFrontmatter = current?.frontmatter;
  useEffect(() => {
    if (!dirty || !showPreview || !previewUrl) return;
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
  }, [dirty, showPreview, previewUrl, previewPath, previewBody, previewFrontmatter, paint]);

  // The dev server reloads the preview after each save; keep its place and any newer unsaved text.
  const onPreviewLoad = () => {
    const win = frame.current?.contentWindow;
    if (!win || !previewUrl) return;
    if (scroll.current.url === previewUrl) win.scrollTo(0, scroll.current.y);
    else scroll.current = { url: previewUrl, y: 0 };
    win.addEventListener('scroll', () => (scroll.current.y = win.scrollY), { passive: true });
    paint();
  };

  // Broken links and missing images, rechecked a moment after typing stops.
  const checkedPath = current?.path;
  const checkedBody = current?.body;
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

  const jumpTo = (issue: LinkIssue) => {
    const ta = textarea.current;
    if (!ta) return;
    setShowIssues(false);
    ta.focus();
    ta.setSelectionRange(issue.index, issue.index + issue.length);
    // Selecting does not scroll a textarea. Lay the text before the issue out in a copy of
    // the textarea's box to learn how far down it sits (long Thai lines wrap, so counting lines is off).
    const mirror = document.createElement('div');
    const style = getComputedStyle(ta);
    mirror.style.cssText = `position:absolute;visibility:hidden;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:break-word;width:${ta.clientWidth}px;font:${style.font};padding:${style.padding};`;
    mirror.textContent = ta.value.slice(0, issue.index);
    document.body.append(mirror);
    ta.scrollTop = mirror.offsetHeight - ta.clientHeight / 3;
    mirror.remove();
  };

  // Autosave 1s after the last keystroke.
  useEffect(() => {
    if (!autosave || !dirty) return;
    const t = setTimeout(save, 1000);
    return () => clearTimeout(t);
  }, [autosave, dirty, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    addEventListener('keydown', onKey);
    addEventListener('beforeunload', onUnload);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('beforeunload', onUnload);
    };
  }, [save, dirty]);

  const update = (patch: Partial<Pick<OpenEntry, 'frontmatter' | 'body'>>) => {
    setCurrent((c) => (c ? { ...c, ...patch } : c));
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
  const requestUpload: RequestUpload = (files) => {
    if (!current || !mediaDir || files.length === 0) return Promise.resolve([]);
    const { promise, resolve } = Promise.withResolvers<Uploaded[]>();
    setUploading({ files, dir: mediaDir, stem: current.id.slice(current.id.lastIndexOf('/') + 1), resolve });
    return promise;
  };
  const pickImage: PickImage = (then) => setPicking(() => then);

  const remove = async () => {
    if (!current || !confirm(`ลบ ${current.path} ?\n(กู้คืนได้จาก git ถ้ายังไม่ได้ publish)`)) return;
    try {
      await api(`/entry?path=${encodeURIComponent(current.path)}`, { method: 'DELETE' });
      setCurrent(null);
      setDirty(false);
      history.replaceState(null, '', location.pathname);
      refreshList();
      refreshGit();
    } catch (e) {
      notify((e as Error).message, true);
    }
  };

  /** Run a list-changing action, then refresh the sidebar and the publish counter. */
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await refreshList();
      refreshGit();
    } catch (e) {
      notify((e as Error).message, true);
    }
  };

  const reorder = (paths: string[], clear = false) => {
    const open = current && paths.includes(current.path) ? current.path : null;
    return act(async () => {
      await api('/reorder', json('POST', { paths, clear }));
      if (!open) return;
      // The open entry's `order` lives in editor state too; adopt the new one so a later save does not undo the drag.
      const fresh = await api<OpenEntry>(`/entry?path=${encodeURIComponent(open)}`);
      setCurrent((c) => (c?.path === open ? { ...c, frontmatter: { ...c.frontmatter, order: fresh.frontmatter.order } } : c));
    });
  };

  const moveToSection = (path: string, section: string) =>
    act(async () => {
      const moved = await api<EntryRef>('/move', json('POST', { path, section }));
      if (current?.path !== path) return;
      setCurrent({ ...current, ...moved });
      history.replaceState(null, '', `?path=${encodeURIComponent(moved.path)}`);
    });

  const relocate = (patch: { slug?: string; section?: string }) =>
    act(async () => {
      if (!current) return;
      if (dirty) await save();
      const moved = await api<EntryRef>('/move', json('POST', { path: current.path, ...patch }));
      setCurrent({ ...current, ...moved });
      history.replaceState(null, '', `?path=${encodeURIComponent(moved.path)}`);
      setMoving(false);
    });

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

  const words = current ? (current.body.match(/[\u0E00-\u0E7F]{5}|[^\s\u0E00-\u0E7F]+/g) ?? []).length : 0;
  const status = saving ? 'กำลังบันทึก…' : dirty ? 'ยังไม่บันทึก' : savedAt ? 'บันทึกแล้ว' : '';

  return (
    <div className="flex h-screen flex-col bg-page text-ink">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-card px-3">
        <a href="/" className="flex items-center gap-2 px-2 font-extrabold" title="ไปหน้าเว็บ">
          <img src="/logo.webp" alt="" className="size-7 rounded-md" />
          <span>
            Pwn<span className="text-primary">ArEalm</span> <span className="font-normal text-muted">Editor</span>
          </span>
        </a>
        <nav className="ml-2 flex items-center gap-1">
          {TABS.map(([id, Icon, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`btn-ghost !py-1.5 ${tab === id ? '!bg-primary-soft !text-primary-strong' : ''}`}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>
        <button className="btn-primary ml-2 !py-1.5" onClick={() => openNew('post')}>
          <Plus size={16} /> เขียนใหม่
        </button>
        <div className="ml-auto flex items-center gap-2 text-sm">
          {status && (
            <span className={dirty ? 'text-amber-500' : 'text-muted'}>
              {saving && <Loader2 size={14} className="mr-1 inline animate-spin" />}
              {status}
            </span>
          )}
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-primary-soft">
            <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} />
            Autosave
          </label>
          <button className="btn-ghost !py-1.5" onClick={save} disabled={!current || saving} title="Ctrl+S">
            <Save size={16} /> บันทึก
          </button>
          <button className="btn-ghost !py-1.5" onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? <EyeOff size={16} /> : <Eye size={16} />} Preview
          </button>
          <button
            className="btn-primary !py-1.5"
            onClick={() => {
              refreshGit();
              setDialog('publish');
            }}
          >
            <Rocket size={16} /> Publish
            {changes.length > 0 && (
              <span className="rounded-md bg-black/20 px-1.5 text-xs font-bold">{changes.length}</span>
            )}
          </button>
        </div>
      </header>

      {tab === 'settings' && <SettingsPanel notify={notify} onSaved={refreshGit} />}
      {tab === 'sections' && <SectionsPanel sections={sections} entries={entries} notify={notify} onSaved={() => act(async () => {})} />}
      {tab === 'media' && <MediaPanel notify={notify} onChanged={refreshGit} />}

      <div className={`min-h-0 flex-1 ${tab === 'content' ? 'flex' : 'hidden'}`}>
        <EntryList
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
          <main className="flex min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-line bg-card px-4 py-2 text-sm">
              <span className="truncate font-mono text-muted">{current.path}</span>
              <a href={current.url} target="_blank" rel="noreferrer" className="icon-btn !size-8" title="เปิดในแท็บใหม่">
                <ExternalLink size={15} />
              </a>
              {issues.length > 0 && (
                <div className="relative">
                  <button
                    className="flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1 text-xs font-bold text-amber-500"
                    onClick={() => setShowIssues((v) => !v)}
                    title="ลิงก์หรือรูปที่จะใช้ไม่ได้บนเว็บจริง"
                  >
                    <TriangleAlert size={14} /> {issues.length} จุดต้องแก้
                  </button>
                  {showIssues && (
                    <ul className="card absolute top-9 left-0 z-20 max-h-80 w-[30rem] overflow-y-auto p-2 shadow-xl">
                      {issues.map((issue) => (
                        <li key={issue.index}>
                          <button className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-primary-soft" onClick={() => jumpTo(issue)}>
                            <span className="flex items-baseline gap-2">
                              <span className="shrink-0 font-mono text-xs text-muted">บรรทัด {issue.line}</span>
                              <span className="truncate font-mono text-xs">{issue.target || '(ว่าง)'}</span>
                            </span>
                            <span className="block text-xs text-amber-500">{issue.message}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <span className="ml-auto shrink-0 text-xs text-muted">{words.toLocaleString()} คำ</span>
              <button className="icon-btn !size-8" onClick={() => setMoving(true)} title="เปลี่ยน slug / ย้าย section">
                <FolderInput size={15} />
              </button>
              <button className="icon-btn !size-8" onClick={duplicate} title="ทำสำเนา">
                <Copy size={15} />
              </button>
              <button className="btn-ghost !py-1" onClick={() => setShowMeta((v) => !v)}>
                <Settings2 size={15} /> ข้อมูลบทความ
              </button>
              <button className="icon-btn !size-8 hover:!text-red-500" onClick={remove} title="ลบ">
                <Trash2 size={15} />
              </button>
            </div>
            <div className="flex min-h-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
                {showMeta && (
                  <MetaForm
                    entry={current}
                    entries={entries}
                    sections={sections}
                    setField={setField}
                    requestUpload={requestUpload}
                    pickImage={pickImage}
                  />
                )}
                <MarkdownEditor
                  textarea={textarea}
                  value={current.body}
                  onChange={(body) => update({ body })}
                  requestUpload={requestUpload}
                  pickImage={pickImage}
                />
              </div>
              {showPreview && (
                <div className="hidden w-1/2 shrink-0 border-l border-line bg-page lg:block">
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
            setDirty(false);
            open(path);
          }}
        />
      )}
      {moving && current && (
        <MoveDialog entry={current} sections={sections} onClose={() => setMoving(false)} onMove={relocate} />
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
        <PublishDialog
          changes={changes}
          dirty={dirty}
          onClose={() => setDialog(null)}
          onDone={(log) => {
            refreshGit();
            notify('Publish แล้ว! Cloudflare จะ build ภายใน ~1 นาที');
            console.info(log);
          }}
        />
      )}

      {toast && (
        <div
          className={`fixed right-4 bottom-4 z-50 max-w-md rounded-xl px-4 py-3 text-sm whitespace-pre-wrap shadow-xl ${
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
  const { entries, sections, current, filter, setFilter, onOpen, onNew, onReorder, onMoveToSection } = props;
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
    const to = list.indexOf(target);
    if (drag.kind === 'lesson' && sectionOf(drag.id) !== sectionOf(target.id)) {
      // Different section: move the file. Its place inside the new section is then set by dragging again.
      onMoveToSection(drag.path, sectionOf(target.id));
      return;
    }
    onReorder(moveItem(list, list.indexOf(drag), to).map((e) => e.path));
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
        onDragOver={(ev) => {
          if (!drag || drag.kind !== e.kind) return;
          ev.preventDefault();
          setOver(e.path);
        }}
        onDrop={(ev) => {
          ev.preventDefault();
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
          {e.frontmatter.draft === true && <span className="chip !px-1.5 !text-[10px]">draft</span>}
        </button>
      </li>
    );

  const heading = 'flex items-center gap-1.5 px-2 pt-2 pb-1 text-xs font-bold tracking-wider text-muted uppercase';
  const addBtn = 'icon-btn ml-auto !size-6';

  return (
    <nav className="flex w-80 shrink-0 flex-col border-r border-line bg-card">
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
    <div className="flex flex-1 items-center justify-center p-8">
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
  setField: (key: string, value: unknown) => void;
  requestUpload: RequestUpload;
  pickImage: PickImage;
}) {
  const { entry, entries, setField, requestUpload, pickImage } = props;
  const fm = entry.frontmatter;
  // What the site falls back to when these two fields are left empty.
  const autoDescription = useMemo(() => excerpt(entry.body), [entry.body]);
  const autoImage = useMemo(() => firstImage(entry.body), [entry.body]);
  const shareImage = str(fm.cover) || autoImage || '/logo.webp';
  const isPost = entry.kind === 'post';
  const downloads = (fm.downloads as { name: string; url: string }[] | undefined) ?? [];
  const credit = (fm.credit as { title?: string; url?: string; author?: string } | undefined) ?? {};
  const [tagsText, setTagsText] = useState(() => ((fm.tags as string[]) ?? []).join(', '));
  useEffect(() => setTagsText(((fm.tags as string[]) ?? []).join(', ')), [entry.path]); // eslint-disable-line

  const categories = [...new Set(entries.filter((e) => e.kind === 'post').map((e) => str(e.frontmatter.category)))].filter(Boolean);
  const allTags = [...new Set(entries.flatMap((e) => (e.frontmatter.tags as string[]) ?? []))];

  const pick = (accept: string, then: (r: Uploaded) => void) =>
    pickFiles(accept, false, async (files) => {
      const [uploaded] = await requestUpload(files);
      if (uploaded) then(uploaded);
    });

  return (
    <div className="grid shrink-0 gap-3 border-b border-line bg-card/60 p-4 sm:grid-cols-2">
      <Field label="ชื่อเรื่อง" wide>
        <input className={`${inputCls} !text-base font-bold`} value={str(fm.title)} onChange={(e) => setField('title', e.target.value)} />
      </Field>
      <Field label="คำอธิบายสั้น (โชว์ในการ์ดและ Google) · เว้นว่างไว้ = ใช้ย่อหน้าแรกของบทความ" wide>
        <input
          className={inputCls}
          value={str(fm.description)}
          placeholder={autoDescription || 'ยังไม่มีย่อหน้าให้ดึงมาใช้'}
          onChange={(e) => setField('description', e.target.value)}
        />
      </Field>

      {isPost ? (
        <>
          <Field label="วันที่">
            <input type="date" className={inputCls} value={str(fm.date).slice(0, 10)} onChange={(e) => setField('date', e.target.value)} />
          </Field>
          <Field label="หมวดหมู่">
            <input list="categories" className={inputCls} value={str(fm.category)} onChange={(e) => setField('category', e.target.value)} />
            <datalist id="categories">
              {['Writeup', 'Article', 'Note', 'News', ...categories].filter((v, i, a) => a.indexOf(v) === i).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={`แท็ก (คั่นด้วย , ) ${allTags.length ? `· มีแล้ว: ${allTags.slice(0, 8).join(', ')}` : ''}`} wide>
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
        <p className="text-xs text-muted sm:col-span-2">
          Section: <b>{props.sections.find((s) => s.id === sectionOf(entry.id))?.title ?? sectionOf(entry.id)}</b> · จัดลำดับหรือย้าย section ได้โดยลากในรายการทางซ้าย
        </p>
      )}

      <Field
        label={`รูปปก (${isPost ? 'โชว์บนหัวบทความ ในการ์ด และตอนแชร์ลิงก์' : 'โชว์ในรายการ Pwnbook และตอนแชร์ลิงก์ ไม่โชว์ในหน้าบทเรียน'}) · เว้นว่างไว้ = ใช้รูปแรกของบทความ`}
        wide
      >
        <div className="flex gap-2">
          <input
            className={inputCls}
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

      <div className="sm:col-span-2">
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

      <Field label="ไฟล์โจทย์ให้ดาวน์โหลด" wide>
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
            onClick={() => pick('', (r) => setField('downloads', [...downloads, { name: r.name, url: r.url }]))}
          >
            <FileUp size={15} /> เพิ่มไฟล์ (.zip, binary, ...)
          </button>
        </div>
      </Field>

      <details className="sm:col-span-2" open={Boolean(credit.url)}>
        <summary className="cursor-pointer text-xs font-bold text-muted">อ้างอิง/แปลจาก (เช่น PAWNYABLE)</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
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

      <label className="flex items-center gap-2 text-sm sm:col-span-2">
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
  requestUpload: RequestUpload;
  pickImage: PickImage;
}) {
  const { textarea: ref, value, onChange, requestUpload, pickImage } = props;
  const [dragging, setDragging] = useState(false);

  /** Insert through execCommand so the browser's undo stack keeps working. */
  const replaceSelection = (text: string, selectFrom?: number, selectTo?: number) => {
    const ta = ref.current!;
    ta.focus();
    const start = ta.selectionStart;
    if (!document.execCommand('insertText', false, text)) {
      ta.setRangeText(text, start, ta.selectionEnd, 'end');
      onChange(ta.value);
    }
    if (selectFrom !== undefined) ta.setSelectionRange(start + selectFrom, start + (selectTo ?? selectFrom));
  };

  const wrap = (before: string, after: string, placeholder: string) => {
    const ta = ref.current!;
    const selected = ta.value.slice(ta.selectionStart, ta.selectionEnd) || placeholder;
    replaceSelection(before + selected + after, before.length, before.length + selected.length);
  };

  const linePrefix = (prefix: string) => {
    const ta = ref.current!;
    const lineStart = ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    const lineEnd = ta.value.indexOf('\n', ta.selectionEnd);
    ta.setSelectionRange(lineStart, lineEnd === -1 ? ta.value.length : lineEnd);
    const lines = ta.value.slice(ta.selectionStart, ta.selectionEnd).split('\n');
    replaceSelection(lines.map((l, i) => prefix.replace('1.', `${i + 1}.`) + l).join('\n'));
  };

  const block = (text: string, cursor: number) => {
    const ta = ref.current!;
    const needsBreak = ta.selectionStart > 0 && ta.value[ta.selectionStart - 1] !== '\n';
    const lead = needsBreak ? '\n\n' : '';
    replaceSelection(lead + text, lead.length + cursor);
  };

  const altOf = (url: string) => url.slice(url.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '').replace(/-/g, ' ');
  const insertImage = (url: string, caption = '') =>
    replaceSelection(`![${altOf(url)}](${url}${caption ? ` "${caption.replace(/"/g, "'")}"` : ''})\n`);

  const insertFiles = async (files: File[]) => {
    for (const { url, name, isImage, caption } of await requestUpload(files)) {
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
      {
        icon: Layers,
        title: 'Diagram: Stack / Memory layout (address | ข้อมูล | หมายเหตุ)',
        run: () => block('```stack title="คำอธิบาย"\nrsp+0x00 | buff[32]\n...\n! rsp+0x28 | Return Address | เขียนทับตรงนี้\n```\n', 9),
      },
      {
        icon: ArrowDownToLine,
        title: 'Diagram: ขั้นตอนจากบนลงล่าง (ชื่อ | ข้อมูล | หมายเหตุ, --- = เส้นแบ่ง)',
        run: () => block('```flow\nprogram.exe | printf()\nkernel32.dll | WriteFile()\n--- syscall\nKernel | ntoskrnl.exe\n```\n', 8),
      },
      {
        icon: Workflow,
        title: 'Diagram: กล่องต่อด้วยลูกศร (A -> ชื่อ { ช่อง | ช่อง } -> B)',
        run: () => block('```chain\nhead -> A { Next | Data } -> B { Next | Data } -> NULL\n```\n', 9),
      },
    ],
    [
      { icon: ImagePlus, title: 'อัปโหลดรูป (หรือ Ctrl+V / ลากมาวาง)', run: () => pickFiles('image/*', true, insertFiles) },
      { icon: Images, title: 'ใส่รูปที่อัปโหลดไว้แล้ว', run: () => pickImage(insertImage) },
      { icon: FileUp, title: 'แนบไฟล์', run: () => pickFiles('', true, insertFiles) },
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
          const mod = e.ctrlKey || e.metaKey;
          if (mod && e.key.toLowerCase() === 'b') (e.preventDefault(), wrap('**', '**', 'ตัวหนา'));
          else if (mod && e.key.toLowerCase() === 'i') (e.preventDefault(), wrap('*', '*', 'ตัวเอียง'));
          else if (mod && e.key.toLowerCase() === 'k') (e.preventDefault(), wrap('[', '](https://)', 'ข้อความ'));
          else if (e.key === 'Tab' && !e.shiftKey) (e.preventDefault(), replaceSelection('  '));
        }}
        className="w-full flex-1 resize-none bg-transparent p-5 font-mono text-[0.9rem] leading-7 outline-none"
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
  onMove: (patch: { slug?: string; section?: string }) => void;
}) {
  const { entry, sections, onClose, onMove } = props;
  const [slug, setSlug] = useState(entry.id.slice(entry.id.lastIndexOf('/') + 1));
  const [section, setSection] = useState(sectionOf(entry.id));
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
        <p className="font-mono text-xs text-muted">→ {isLesson ? `/pwnbook/${section}/${slug}/` : `/blog/${slug}/`}</p>
        <p className="text-xs text-amber-500">URL จะเปลี่ยน ลิงก์เก่าที่เคยแชร์ไปจะเข้าไม่ได้ และลิงก์จากบทอื่นที่ชี้มาหน้านี้ต้องแก้เอง</p>
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn-primary" onClick={() => onMove(isLesson ? { slug, section } : { slug })}>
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

function PublishDialog(props: { changes: GitChange[]; dirty: boolean; onClose: () => void; onDone: (log: string) => void }) {
  const { changes, dirty, onClose, onDone } = props;
  const [message, setMessage] = useState('Update content');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState('');
  const [error, setError] = useState('');

  const publish = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ log: string }>('/publish', json('POST', { message }));
      setLog(res.log);
      onDone(res.log);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Publish ขึ้นเว็บ" onClose={onClose}>
      {log ? (
        <div className="space-y-3">
          <p className="font-bold text-green-600">✓ ส่งขึ้น GitHub แล้ว Cloudflare จะ build และอัปเดตเว็บภายใน ~1 นาที</p>
          <pre className="max-h-60 overflow-auto rounded-lg bg-page p-3 text-xs">{log}</pre>
          <div className="flex justify-end">
            <button className="btn-primary" onClick={onClose}>
              ปิด
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {dirty && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-600">มีการแก้ไขที่ยังไม่บันทึก กดบันทึกก่อน publish</p>}
          {changes.length === 0 ? (
            <p className="text-muted">ไม่มีอะไรเปลี่ยนแปลง</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-auto rounded-lg bg-page p-3 font-mono text-xs">
              {changes.map((c) => (
                <li key={c.path}>
                  <span className="inline-block w-6 font-bold text-primary-strong">{c.code}</span>
                  {c.path}
                </li>
              ))}
            </ul>
          )}
          <Field label="ข้อความ commit (สรุปว่าแก้อะไร)">
            <input className={inputCls} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <p className="text-xs text-muted">บทความที่ยังติ๊ก Draft อยู่จะถูกส่งขึ้น GitHub แต่ยังไม่โชว์บนเว็บ</p>
          {error && <pre className="max-h-48 overflow-auto rounded-lg bg-red-500/10 p-3 text-xs whitespace-pre-wrap text-red-500">{error}</pre>}
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" onClick={onClose}>
              ยกเลิก
            </button>
            <button className="btn-primary" onClick={publish} disabled={busy || changes.length === 0 || dirty}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Rocket size={16} />} Publish
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

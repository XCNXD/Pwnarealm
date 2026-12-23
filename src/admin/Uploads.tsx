import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import {
  api,
  errorText,
  Field,
  fmtSize,
  IMAGE,
  inputCls,
  isImageFile,
  MAX_UPLOAD,
  Modal,
  toFileName,
  type MediaFile,
  type Notify,
} from './shared';

export interface Uploaded {
  url: string;
  name: string;
  isImage: boolean;
  /** Text to show under the image; empty for none. */
  caption: string;
}

/** Files waiting for a name and a folder. `resolve` settles the caller with whatever went up, possibly nothing. */
export interface UploadRequest {
  files: File[];
  /** Default folder under /images or /downloads, e.g. `pwnbook/kernel/intro`. */
  dir: string;
  /** Base for naming clipboard images, which arrive without a name of their own. */
  stem: string;
  /** Challenge files and attachments go up byte for byte, so no offer to re-encode them. */
  exact?: boolean;
  resolve: (uploaded: Uploaded[]) => void;
}

interface Row {
  file: File;
  isImage: boolean;
  stem: string;
  ext: string;
  caption: string;
  preview?: string;
  /** WebP re-encode of a large png/jpeg, once the browser has made it. `shrink` uploads it instead of the file. */
  webp?: Blob;
  shrink: boolean;
}

/** A png/jpeg above this is worth offering as WebP; smaller ones gain too little to bother the author. */
const WEBP_OVER = 400 * 1024;

async function toWebp(file: File) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { promise, resolve } = Promise.withResolvers<Blob | null>();
  canvas.toBlob(resolve, 'image/webp', 0.9);
  const blob = await promise;
  // A browser that cannot encode WebP hands back a PNG instead.
  return blob?.type === 'image/webp' ? blob : null;
}

const dirOf = (url: string) => url.slice(url.indexOf('/', 1) + 1, url.lastIndexOf('/'));
// Mirrors MEDIA_DIR on the server, so a bad folder is caught before any upload starts.
const DIR = /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/;

/** Name the files and pick their folder before they are uploaded. */
export function UploadDialog(props: { request: UploadRequest; notify: Notify; onDone: (uploaded: Uploaded[]) => void }) {
  const { request, notify, onDone } = props;
  const [media, setMedia] = useState<MediaFile[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [imageDir, setImageDir] = useState(request.dir);
  const [fileDir, setFileDir] = useState(request.dir);
  const [busy, setBusy] = useState(false);
  const done = useRef<Uploaded[]>([]);

  // The library gives the next free number for pasted images, folder suggestions and name clashes.
  useEffect(() => {
    api<{ media: MediaFile[] }>('/media').then(
      (r) => setMedia(r.media),
      () => setMedia([]),
    );
  }, []);

  useEffect(() => {
    if (!media) return;
    let alive = true;
    let next = media.filter((m) => m.url.startsWith(`/images/${request.dir}/`)).length;
    const made = request.files.map((file): Row => {
      const isImage = isImageFile(file);
      const dot = file.name.lastIndexOf('.');
      const ext = dot > 0 ? file.name.slice(dot).toLowerCase() : isImage ? '.png' : '';
      const unnamed = !file.name || file.name === 'image.png';
      return {
        file,
        isImage,
        ext,
        stem: unnamed ? `${request.stem}-${++next}` : toFileName(dot > 0 ? file.name.slice(0, dot) : file.name),
        caption: '',
        preview: isImage ? URL.createObjectURL(file) : undefined,
        shrink: false,
      };
    });
    setRows(made);
    // Gifs may be animated and everything else is not a photo or screenshot: only png and jpeg are re-encoded.
    for (const row of made) {
      if (request.exact || row.file.size <= WEBP_OVER || !/^\.(?:png|jpe?g)$/.test(row.ext)) continue;
      toWebp(row.file).then(
        (webp) => {
          // Ticked from the start only when it really is smaller.
          if (alive && webp) setRows((rs) => rs.map((r) => (r.file === row.file ? { ...r, webp, shrink: webp.size < r.file.size } : r)));
        },
        () => {},
      );
    }
    return () => {
      alive = false;
      made.forEach((r) => r.preview && URL.revokeObjectURL(r.preview));
    };
  }, [media, request]);

  const dirs = useMemo(() => {
    const of = (prefix: string) =>
      [...new Set((media ?? []).filter((m) => m.url.startsWith(prefix)).map((m) => dirOf(m.url)))].filter(Boolean).sort();
    return { image: of('/images/'), file: of('/downloads/') };
  }, [media]);
  const taken = useMemo(() => new Set((media ?? []).map((m) => m.url)), [media]);

  const edit = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const payload = (r: Row) => (r.shrink && r.webp ? r.webp : r.file);
  const nameOf = (r: Row) => `${toFileName(r.stem)}${r.shrink && r.webp ? '.webp' : r.ext}`;
  const target = (r: Row) => `/${r.isImage ? 'images' : 'downloads'}/${r.isImage ? imageDir : fileDir}/${nameOf(r)}`;
  const tooBig = (r: Row) => payload(r).size > MAX_UPLOAD;
  // Closing mid-upload would settle the caller before the remaining files are up, and they would never be inserted.
  const close = () => {
    if (!busy) onDone(done.current);
  };

  const submit = async () => {
    const badDir = [rows.some((r) => r.isImage) && imageDir, rows.some((r) => !r.isImage) && fileDir].find((d) => d !== false && !DIR.test(d));
    if (badDir !== undefined) return notify('โฟลเดอร์ใช้ได้เฉพาะ a-z, 0-9, -, _ และ / เช่น pwnbook/kernel/intro', true);
    setBusy(true);
    let left = rows;
    try {
      for (const r of rows) {
        const q = new URLSearchParams({ kind: r.isImage ? 'image' : 'file', dir: r.isImage ? imageDir : fileDir, name: nameOf(r) });
        const res = await api<{ url: string; name: string }>(`/upload?${q}`, { method: 'POST', body: payload(r) });
        done.current.push({ ...res, isImage: r.isImage, caption: r.caption.trim() });
        left = left.filter((x) => x !== r);
      }
      onDone(done.current);
    } catch (e) {
      // Keep only what still has to go up, so a retry does not upload the others twice.
      setRows(left);
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const hasImages = rows.some((r) => r.isImage);
  const hasFiles = rows.some((r) => !r.isImage);

  return (
    <Modal title={rows.length > 1 ? `อัปโหลด ${rows.length} ไฟล์` : 'ตั้งชื่อไฟล์ก่อนอัปโหลด'} onClose={close} width="max-w-2xl">
      {!media ? (
        <p className="text-muted">กำลังโหลด…</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <ul className="space-y-3">
            {rows.map((r, i) => (
              <li key={i} className="flex gap-3">
                <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-page">
                  {r.preview ? (
                    <img src={r.preview} alt="" className="size-full object-contain" />
                  ) : (
                    <span className="font-mono text-xs text-muted">{r.ext.slice(1).toUpperCase() || 'FILE'}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      autoFocus={i === 0}
                      onFocus={(e) => e.target.select()}
                      className={`${inputCls} font-mono`}
                      aria-label="ชื่อไฟล์"
                      value={r.stem}
                      onChange={(e) => edit(i, { stem: e.target.value })}
                    />
                    <span className="shrink-0 font-mono text-sm text-muted">{r.shrink && r.webp ? '.webp' : r.ext}</span>
                    {rows.length > 1 && (
                      <button type="button" className="icon-btn !size-8 shrink-0" title="ไม่อัปโหลดไฟล์นี้" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  {r.isImage && (
                    <input
                      className={inputCls}
                      placeholder="ข้อความใต้รูป (ไม่ใส่ก็ได้)"
                      value={r.caption}
                      onChange={(e) => edit(i, { caption: e.target.value })}
                    />
                  )}
                  {r.webp && (
                    <label className="flex cursor-pointer flex-wrap items-center gap-x-1.5 text-xs">
                      <input type="checkbox" checked={r.shrink} onChange={(e) => edit(i, { shrink: e.target.checked })} />
                      ย่อเป็น WebP {fmtSize(r.file.size)} → {fmtSize(r.webp.size)}
                      {r.webp.size >= r.file.size && <span className="text-muted">(ไม่เล็กลง)</span>}
                    </label>
                  )}
                  <p className="font-mono text-xs break-all text-muted">
                    → {target(r)}
                    {taken.has(target(r)) && <span className="ml-2 font-sans text-amber-500">มีชื่อนี้แล้ว ระบบจะเติมเลขต่อท้ายให้</span>}
                  </p>
                  {tooBig(r) && (
                    <p className={`text-xs ${errorText}`}>ใหญ่เกิน 25 MiB ขึ้น Cloudflare ไม่ได้ อัปไฟล์นี้ขึ้น GitHub Releases แล้วใส่ลิงก์แทน</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {hasImages && (
            <Field label="โฟลเดอร์รูป (อยู่ใต้ /images/)">
              <input list="image-dirs" className={`${inputCls} font-mono`} value={imageDir} onChange={(e) => setImageDir(e.target.value)} />
              <datalist id="image-dirs">
                {dirs.image.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </Field>
          )}
          {hasFiles && (
            <Field label="โฟลเดอร์ไฟล์แนบ (อยู่ใต้ /downloads/)">
              <input list="file-dirs" className={`${inputCls} font-mono`} value={fileDir} onChange={(e) => setFileDir(e.target.value)} />
              <datalist id="file-dirs">
                {dirs.file.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </Field>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-xs text-muted">กด Enter เพื่ออัปโหลดเลย</span>
            <button type="button" className="btn-ghost" onClick={close} disabled={busy}>
              ยกเลิก
            </button>
            <button className="btn-primary" disabled={busy || rows.length === 0 || rows.some(tooBig)}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} อัปโหลด
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Choose an image that is already in public/images. Images in `prefer` (the open entry's folder) come first. */
export function MediaPicker(props: { prefer?: string; onPick: (url: string) => void; onClose: () => void; notify: Notify }) {
  const { prefer, onPick, onClose, notify } = props;
  const [media, setMedia] = useState<MediaFile[] | null>(null);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    api<{ media: MediaFile[] }>('/media').then(
      (r) => setMedia(r.media),
      (e: Error) => notify(e.message, true),
    );
  }, [notify]);

  const mine = (m: MediaFile) => prefer !== undefined && m.url.startsWith(`/images/${prefer}/`);
  // The server lists newest first; a stable sort keeps that order inside each group.
  const images = (media ?? [])
    .filter((m) => IMAGE.test(m.url) && m.url.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => Number(mine(b)) - Number(mine(a)));

  return (
    <Modal title="เลือกรูป" onClose={onClose} width="max-w-4xl">
      <input autoFocus className={`${inputCls} mb-3`} placeholder="ค้นหาชื่อไฟล์หรือโฟลเดอร์…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {!media ? (
        <p className="text-muted">กำลังโหลด…</p>
      ) : images.length === 0 ? (
        <p className="text-muted">ไม่พบรูป วางรูปในช่องเขียนด้วย Ctrl+V หรือกดอัปโหลดก่อน</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((m) => (
            <li key={m.url}>
              <button
                type="button"
                className="group block w-full overflow-hidden rounded-lg border border-line text-left transition hover:border-primary"
                onClick={() => onPick(m.url)}
                title={m.url}
              >
                <span className="flex aspect-video items-center justify-center bg-page">
                  <img src={m.url} alt="" loading="lazy" className="size-full object-contain" />
                </span>
                <span className="flex items-center gap-1 px-2 py-1 text-xs">
                  <span className="min-w-0 flex-1 truncate font-mono">{m.url.split('/').pop()}</span>
                  {mine(m) && <span className="chip shrink-0 !px-1.5 !text-[10px]">บทนี้</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

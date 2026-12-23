import type { IncomingMessage, ServerResponse } from 'node:http';

export class HttpError extends Error {
  readonly status: number;
  /** More fields for the JSON answer beside `error`, such as `code` and `files`. */
  readonly extra: Record<string, unknown>;

  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

const LOOPBACK = /^(?:::1|(?:::ffff:)?127(?:\.\d{1,3}){3})$/;

/**
 * Why a request may not use the API, or undefined when it may. The API writes files and pushes
 * with the author's git credentials, so it answers only the /admin page of this dev server:
 *
 * - the socket is loopback, so `astro dev --host` does not open it to the network;
 * - `x-pwn-admin` is set, which a form or a `no-cors` fetch from another site cannot do;
 * - the browser says the request is same-origin. Vite's CORS allows any localhost port, so the
 *   header alone would still let another local dev server in.
 *
 * A client that sends neither `Sec-Fetch-Site` nor `Origin` is not a browser on another site.
 */
export function refusal(req: IncomingMessage): string | undefined {
  if (!LOOPBACK.test(req.socket.remoteAddress ?? '')) return 'editor ใช้ได้จากเครื่องที่รัน npm run dev เท่านั้น';
  if (req.headers['x-pwn-admin'] !== '1') return 'editor รับคำขอจากหน้า /admin/ เท่านั้น';
  const site = req.headers['sec-fetch-site'];
  const { origin, host } = req.headers;
  const sameOrigin =
    (site === undefined || site === 'same-origin') &&
    (origin === undefined || origin === `http://${host}` || origin === `https://${host}`);
  return sameOrigin ? undefined : 'editor ไม่รับคำขอจากเว็บอื่น';
}

/** The whole body. One over `limit` bytes is read to its end, so the client gets the answer, but not kept. */
export async function readBody(req: IncomingMessage, limit: number, tooLarge: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size <= limit) chunks.push(chunk as Buffer);
    else chunks.length = 0;
  }
  if (size > limit) throw new HttpError(413, tooLarge);
  return Buffer.concat(chunks);
}

const JSON_LIMIT = 16 * 1024 * 1024;

export async function readJson<T extends object>(req: IncomingMessage): Promise<T> {
  // A cross-site form can only send text/plain, urlencoded or multipart bodies.
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    throw new HttpError(415, 'ต้องส่งเป็น application/json');
  }
  const text = (await readBody(req, JSON_LIMIT, 'ข้อมูลใหญ่เกินไป')).toString('utf8');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'JSON ไม่ถูกต้อง');
  }
  if (typeof data !== 'object' || data === null) throw new HttpError(400, 'JSON ต้องเป็น object');
  return data as T;
}

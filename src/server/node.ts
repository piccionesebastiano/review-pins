import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { ReviewHandler } from './handler';

type ParsedRequest = IncomingMessage & { originalUrl?: string; body?: unknown };

/** Body for the Web Request: the raw stream, or what a body parser (express.json()) already read. */
function bodyOf(req: ParsedRequest): BodyInit {
  if (!req.readableEnded && req.body === undefined) return Readable.toWeb(req) as unknown as ReadableStream;
  if (typeof req.body === 'string' || req.body instanceof Uint8Array) return req.body as BodyInit;
  return JSON.stringify(req.body ?? null);
}

/** Adapts the Web handler to `node:http` / Express / Connect: `app.use('/api/review-comments', toNodeListener(handler))`. */
export function toNodeListener(handler: ReviewHandler) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const host = req.headers.host ?? 'localhost';
      const parsed = req as ParsedRequest;
      const url = new URL(parsed.originalUrl ?? req.url ?? '/', `http://${host}`);
      const headers = new Headers();
      Object.entries(req.headers).forEach(([key, value]) => {
        if (key === 'content-length' && parsed.body !== undefined) return; // body re-serialised below
        if (Array.isArray(value)) value.forEach(item => headers.append(key, item));
        else if (value !== undefined) headers.set(key, value);
      });
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(url, {
        method: req.method, headers,
        ...(hasBody ? { body: bodyOf(parsed), duplex: 'half' } : {}),
      } as RequestInit);
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error('review-pins: node adapter failed:', error instanceof Error ? error.message : 'unknown error');
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('{"error":"SERVICE_UNAVAILABLE"}');
    }
  };
}

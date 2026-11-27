import { parseNewComment, parsePagePath, parseStatus, parseStatusChange, ReviewValidationError } from '../core/validate';
import type { ReviewFilter, ReviewStore } from '../core/types';
import { DEFAULT_MAX_BODY_BYTES, readJsonBody } from './body';
import { ReviewHttpError } from './errors';
import { ReviewStoreFullError } from '../stores/shared';
import { hostAllowed, hostnameOf, type HostPolicy } from './hosts';
import { createMemoryRateLimiter, type RateLimiter, type RateLimitOptions } from './rate-limit';

export interface ReviewHandlerOptions {
  store: ReviewStore;
  /** Default: on only when NODE_ENV is "development". When off, every request gets 404. */
  enabled?: boolean | (() => boolean);
  /** Hosts besides loopback the API answers on, e.g. `['*.ngrok-free.app', '192.168.1.20']`. */
  allowedHosts?: HostPolicy;
  /** Default: 600 reads and 60 writes per minute. `false` disables it; pass your own limiter for shared limits. */
  rateLimit?: false | RateLimitOptions | RateLimiter;
  maxBodyBytes?: number;
  /** Called with unexpected errors (store failures). Default: a one-line console.error without request data. */
  onError?: (error: unknown) => void;
}

export type ReviewHandler = (request: Request) => Promise<Response>;

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };

const defaultEnabled = () => typeof process !== 'undefined' && process.env?.NODE_ENV === 'development';

function limiterFrom(option: ReviewHandlerOptions['rateLimit']): RateLimiter | null {
  if (option === false) return null;
  if (option && 'take' in option) return option;
  return createMemoryRateLimiter(option ?? {});
}

/** Throws unless the request comes from an allowed host, from that same origin (writes always need Origin). */
export function guardRequest(request: Request, allowedHosts?: HostPolicy): void {
  const host = request.headers.get('host') ?? new URL(request.url).host;
  const hostname = hostnameOf(host);
  if (!hostname || !hostAllowed(hostname, allowedHosts)) throw new ReviewHttpError('NOT_FOUND', 404);
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ReviewHttpError('ORIGIN_DENIED', 403);
  const origin = request.headers.get('origin');
  const write = request.method !== 'GET' && request.method !== 'HEAD';
  const sameOrigin = origin === `http://${host}` || origin === `https://${host}`;
  if ((write || origin !== null) && !sameOrigin) throw new ReviewHttpError('ORIGIN_DENIED', 403);
}

function filterFrom(url: URL): ReviewFilter {
  const path = url.searchParams.get('path');
  const status = url.searchParams.get('status');
  return { ...(path ? { pagePath: parsePagePath(path) } : {}), ...(status ? { status: parseStatus(status) } : {}) };
}

async function route(request: Request, store: ReviewStore, maxBodyBytes: number): Promise<{ data: unknown; status: number }> {
  if (request.method === 'GET') return { data: await store.list(filterFrom(new URL(request.url))), status: 200 };
  if (request.method === 'POST') {
    const input = parseNewComment(await readJsonBody(request, maxBodyBytes));
    return { data: await store.create(input), status: 201 };
  }
  if (request.method === 'PATCH') {
    const { id, status } = parseStatusChange(await readJsonBody(request, maxBodyBytes));
    const updated = await store.setStatus(id, status);
    if (!updated) throw new ReviewHttpError('NOT_FOUND', 404);
    return { data: updated, status: 200 };
  }
  throw new ReviewHttpError('METHOD_NOT_ALLOWED', 405);
}

/**
 * A Web-standard `(Request) => Response` handler for GET (list), POST (create) and PATCH (status).
 * Usable wherever the Fetch API is (Next.js route handlers, Remix, SvelteKit, Hono…); see `toNodeListener` for node:http.
 */
export function createReviewHandler(options: ReviewHandlerOptions): ReviewHandler {
  const limiter = limiterFrom(options.rateLimit);
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const isEnabled = typeof options.enabled === 'function' ? options.enabled : () => options.enabled ?? defaultEnabled();
  const onError = options.onError ?? ((error: unknown) => console.error('review-pins: request failed:', error instanceof Error ? error.message : 'unknown error'));

  return async request => {
    try {
      if (!isEnabled()) throw new ReviewHttpError('NOT_FOUND', 404);
      guardRequest(request, options.allowedHosts);
      if (limiter && !(await limiter.take(request.method === 'GET' ? 'read' : 'write'))) throw new ReviewHttpError('RATE_LIMITED', 429);
      const { data, status } = await route(request, options.store, maxBodyBytes);
      return Response.json({ data }, { status, headers: HEADERS });
    } catch (error) {
      if (error instanceof ReviewHttpError) {
        const allow: Record<string, string> = error.status === 405 ? { Allow: 'GET, POST, PATCH' } : {};
        return Response.json({ error: error.code }, { status: error.status, headers: { ...HEADERS, ...allow } });
      }
      if (error instanceof ReviewStoreFullError) return Response.json({ error: error.code }, { status: 507, headers: HEADERS });
      if (error instanceof ReviewValidationError) return Response.json({ error: error.code, field: error.field }, { status: 422, headers: HEADERS });
      onError(error);
      return Response.json({ error: 'SERVICE_UNAVAILABLE' }, { status: 503, headers: HEADERS });
    }
  };
}

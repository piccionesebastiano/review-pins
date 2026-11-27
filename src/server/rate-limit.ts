export type RateKind = 'read' | 'write';

export interface RateLimiter {
  /** True when the request may proceed. */
  take(kind: RateKind): boolean | Promise<boolean>;
}

export interface RateLimitOptions {
  readsPerMinute?: number;
  writesPerMinute?: number;
  now?: () => number;
}

const WINDOW_MS = 60_000;

/** Fixed one-minute window per kind, shared by all callers of this process (the tool is single-team by design). */
export function createMemoryRateLimiter(options: RateLimitOptions = {}): RateLimiter {
  const limits: Record<RateKind, number> = { read: options.readsPerMinute ?? 600, write: options.writesPerMinute ?? 60 };
  const now = options.now ?? Date.now;
  let windows: Record<RateKind, { start: number; count: number }> = { read: { start: 0, count: 0 }, write: { start: 0, count: 0 } };
  return {
    take(kind) {
      const time = now();
      const current = windows[kind];
      const next = time - current.start >= WINDOW_MS ? { start: time, count: 1 } : { start: current.start, count: current.count + 1 };
      windows = { ...windows, [kind]: next };
      return next.count <= limits[kind];
    },
  };
}

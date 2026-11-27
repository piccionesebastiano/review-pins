import { LIMITS } from '../core/validate';
import type { NewReviewComment, ReviewComment, ReviewFilter, ReviewStatus } from '../core/types';

export const DEFAULT_MAX_COMMENTS = 5000;

export class ReviewStoreFullError extends Error {
  readonly code = 'STORE_FULL';
  constructor(readonly max: number) { super(`review-pins: the store already holds ${max} notes`); this.name = 'ReviewStoreFullError'; }
}

export function assertRoom(count: number, max = DEFAULT_MAX_COMMENTS): void {
  if (count >= max) throw new ReviewStoreFullError(max);
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function buildComment(input: NewReviewComment, id: string, now: Date): ReviewComment {
  return { id, createdAt: now.toISOString(), ...input, status: 'OPEN', resolvedAt: null };
}

/** DONE keeps its first resolution time; reopening clears it. */
export function withStatus(comment: ReviewComment, status: ReviewStatus, now: Date): ReviewComment {
  const resolvedAt = status === 'DONE' ? comment.resolvedAt ?? now.toISOString() : null;
  return { ...comment, status, resolvedAt };
}

/** Same ordering and cap as the SQL store: by page, then oldest first. */
export function select(comments: readonly ReviewComment[], filter: ReviewFilter = {}): ReviewComment[] {
  return comments
    .filter(item => (filter.pagePath === undefined || item.pagePath === filter.pagePath)
      && (filter.status === undefined || item.status === filter.status))
    .slice()
    .sort((a, b) => (a.pagePath === b.pagePath ? a.createdAt.localeCompare(b.createdAt) : a.pagePath < b.pagePath ? -1 : 1))
    .slice(0, LIMITS.maxResults);
}

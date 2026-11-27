import type { NewReviewComment, ReviewComment, ReviewFilter, ReviewStatus, ReviewStore } from '../core/types';
import { assertRoom, buildComment, newId, select, withStatus } from './shared';

export interface MemoryStoreOptions {
  initial?: readonly ReviewComment[];
  now?: () => Date;
  /** Refuse new notes beyond this many (default 5000). */
  maxComments?: number;
}

/** Keeps notes in process memory: handy for demos and tests, lost on restart. */
export function createMemoryStore(options: MemoryStoreOptions = {}): ReviewStore {
  const now = options.now ?? (() => new Date());
  let comments: readonly ReviewComment[] = [...(options.initial ?? [])];
  return {
    async list(filter?: ReviewFilter) { return select(comments, filter); },
    async create(input: NewReviewComment) {
      assertRoom(comments.length, options.maxComments);
      const created = buildComment(input, newId(), now());
      comments = [...comments, created];
      return created;
    },
    async setStatus(id: string, status: ReviewStatus) {
      const current = comments.find(item => item.id === id);
      if (!current) return null;
      const updated = withStatus(current, status, now());
      comments = comments.map(item => (item.id === id ? updated : item));
      return updated;
    },
  };
}

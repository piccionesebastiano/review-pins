export type ReviewDevice = 'mobile' | 'tablet' | 'desktop';
export type ReviewStatus = 'OPEN' | 'DONE';

/** A review note pinned to an element of a page. Dates are ISO 8601 strings. */
export interface ReviewComment {
  id: string;
  createdAt: string;
  pagePath: string;
  selector: string;
  elementText: string;
  xRatio: number;
  yRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  device: ReviewDevice;
  author: string;
  body: string;
  status: ReviewStatus;
  resolvedAt: string | null;
}

/** A validated, normalised note ready to be stored (device already derived from the viewport). */
export interface NewReviewComment {
  pagePath: string;
  selector: string;
  elementText: string;
  xRatio: number;
  yRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  device: ReviewDevice;
  author: string;
  body: string;
}

export interface ReviewFilter {
  pagePath?: string;
  status?: ReviewStatus;
}

/** Where notes live. Implementations: memory, JSON file, PostgreSQL, or your own. */
export interface ReviewStore {
  list(filter?: ReviewFilter): Promise<ReviewComment[]>;
  create(input: NewReviewComment): Promise<ReviewComment>;
  /** Returns the updated note, or null when the id does not exist. */
  setStatus(id: string, status: ReviewStatus): Promise<ReviewComment | null>;
}

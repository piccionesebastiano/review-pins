import { LIMITS, parsePagePath } from '../core/validate';
import type { NewReviewComment, ReviewComment, ReviewDevice, ReviewFilter, ReviewStatus, ReviewStore } from '../core/types';
import { POSTGRES_SCHEMA } from './postgres-schema';

/** Anything with a `pg`-style `query(text, params)`: a `pg` Pool or Client, PGlite, a transaction handle. */
export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export { POSTGRES_SCHEMA };

const COLUMNS = `id, created_at, page_path, selector, element_text, x_ratio, y_ratio, viewport_width, viewport_height,
  device, author, body, status, resolved_at`;

const iso = (value: unknown) => (value instanceof Date ? value : new Date(String(value))).toISOString();

function toComment(row: Record<string, unknown>): ReviewComment {
  return {
    id: String(row.id),
    createdAt: iso(row.created_at),
    pagePath: String(row.page_path),
    selector: String(row.selector),
    elementText: String(row.element_text),
    xRatio: Number(row.x_ratio),
    yRatio: Number(row.y_ratio),
    viewportWidth: Number(row.viewport_width),
    viewportHeight: Number(row.viewport_height),
    device: row.device as ReviewDevice,
    author: String(row.author),
    body: String(row.body),
    status: row.status as ReviewStatus,
    resolvedAt: row.resolved_at === null || row.resolved_at === undefined ? null : iso(row.resolved_at),
  };
}

/** Creates the table and indexes when missing (idempotent). Prefer your own migrations in production-like setups. */
export async function ensurePostgresSchema(db: Queryable): Promise<void> {
  // One statement per call: some drivers (prepared/extended protocol) refuse multi-statement strings.
  const statements = POSTGRES_SCHEMA.split(/;\s*$/m).map(sql => sql.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
  for (const statement of statements) await db.query(statement);
}

/** Stores notes in the `review_comments` table (see sql/schema.sql). Queries are parameterised. */
export function createPostgresStore(db: Queryable): ReviewStore {
  return {
    async list(filter: ReviewFilter = {}) {
      const pagePath = filter.pagePath === undefined ? null : parsePagePath(filter.pagePath);
      const result = await db.query(`SELECT ${COLUMNS} FROM review_comments
        WHERE ($1::text IS NULL OR page_path = $1) AND ($2::text IS NULL OR status = $2)
        ORDER BY page_path, created_at LIMIT ${LIMITS.maxResults}`, [pagePath, filter.status ?? null]);
      return result.rows.map(toComment);
    },
    async create(input: NewReviewComment) {
      const result = await db.query(`INSERT INTO review_comments(page_path, selector, element_text, x_ratio, y_ratio,
          viewport_width, viewport_height, device, author, body)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${COLUMNS}`,
      [input.pagePath, input.selector, input.elementText, input.xRatio, input.yRatio, input.viewportWidth,
        input.viewportHeight, input.device, input.author, input.body]);
      return toComment(result.rows[0]!);
    },
    async setStatus(id: string, status: ReviewStatus) {
      const result = await db.query(`UPDATE review_comments
        SET status = $2::text, resolved_at = CASE WHEN $2::text = 'DONE' THEN coalesce(resolved_at, now()) ELSE NULL END
        WHERE id = $1::uuid RETURNING ${COLUMNS}`, [id, status]);
      return result.rows[0] ? toComment(result.rows[0]) : null;
    },
  };
}

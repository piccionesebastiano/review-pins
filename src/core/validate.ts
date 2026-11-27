import type { NewReviewComment, ReviewDevice, ReviewStatus } from './types';

export const LIMITS = {
  pagePath: 300,
  selector: 600,
  elementText: 120,
  author: 60,
  body: 2000,
  viewportMin: 200,
  viewportMax: 8000,
  maxResults: 500,
} as const;

export class ReviewValidationError extends Error {
  readonly code = 'INVALID_INPUT';
  constructor(readonly field: string, message: string) {
    super(`${field}: ${message}`);
    this.name = 'ReviewValidationError';
  }
}

export function deviceFor(width: number): ReviewDevice {
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

const PAGE_PATH = /^\/[^\s?#]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEW_FIELDS = ['pagePath', 'selector', 'elementText', 'xRatio', 'yRatio', 'viewportWidth', 'viewportHeight', 'author', 'body'];

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ReviewValidationError('body', 'expected an object');
  return input as Record<string, unknown>;
}

function rejectUnknown(data: Record<string, unknown>, allowed: string[]): void {
  const extra = Object.keys(data).find(key => !allowed.includes(key));
  if (extra) throw new ReviewValidationError(extra, 'unknown field');
}

function text(data: Record<string, unknown>, field: string): string {
  const value = data[field];
  if (typeof value !== 'string') throw new ReviewValidationError(field, 'expected a string');
  return value;
}

function optionalText(data: Record<string, unknown>, field: string): string {
  return data[field] === undefined ? '' : text(data, field);
}

/** Code points, not UTF-16 units: never splits an emoji or other surrogate pair. */
const cut = (value: string, max: number) => Array.from(value).slice(0, max).join('');
// C0/C1 controls (ESC sequences could rewrite a terminal showing the CLI output). Tab and newline stay in bodies.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
const stripControls = (value: string) => value.replace(CONTROL, '');
const singleLine = (value: string, max: number) => cut(stripControls(value).replace(/\s+/g, ' ').trim(), max);

function ratio(data: Record<string, unknown>, field: string): number {
  const value = data[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new ReviewValidationError(field, 'expected a number between 0 and 1');
  return Math.round(value * 10000) / 10000;
}

function viewport(data: Record<string, unknown>, field: string): number {
  const value = data[field];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < LIMITS.viewportMin || value > LIMITS.viewportMax) {
    throw new ReviewValidationError(field, `expected an integer between ${LIMITS.viewportMin} and ${LIMITS.viewportMax}`);
  }
  return value;
}

export { stripControls };

export function parsePagePath(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > LIMITS.pagePath || !PAGE_PATH.test(value)) {
    throw new ReviewValidationError('pagePath', 'expected a path starting with / without query or hash');
  }
  return value;
}

/** Validates and normalises a note sent by the widget. Unknown fields are refused. */
export function parseNewComment(input: unknown): NewReviewComment {
  const data = record(input);
  rejectUnknown(data, NEW_FIELDS);
  const selector = stripControls(text(data, 'selector')).trim();
  if (selector.length < 1 || selector.length > LIMITS.selector) throw new ReviewValidationError('selector', `expected 1-${LIMITS.selector} characters`);
  const body = stripControls(text(data, 'body')).trim();
  if (body.length < 1 || body.length > LIMITS.body) throw new ReviewValidationError('body', `expected 1-${LIMITS.body} characters`);
  const viewportWidth = viewport(data, 'viewportWidth');
  return {
    pagePath: parsePagePath(data.pagePath),
    selector,
    elementText: singleLine(optionalText(data, 'elementText'), LIMITS.elementText),
    xRatio: ratio(data, 'xRatio'),
    yRatio: ratio(data, 'yRatio'),
    viewportWidth,
    viewportHeight: viewport(data, 'viewportHeight'),
    device: deviceFor(viewportWidth),
    author: singleLine(optionalText(data, 'author'), LIMITS.author),
    body,
  };
}

export function parseStatus(value: unknown): ReviewStatus {
  if (value !== 'OPEN' && value !== 'DONE') throw new ReviewValidationError('status', 'expected OPEN or DONE');
  return value;
}

export function parseStatusChange(input: unknown): { id: string; status: ReviewStatus } {
  const data = record(input);
  rejectUnknown(data, ['id', 'status']);
  if (typeof data.id !== 'string' || !UUID.test(data.id)) throw new ReviewValidationError('id', 'expected a UUID');
  return { id: data.id.toLowerCase(), status: parseStatus(data.status) };
}

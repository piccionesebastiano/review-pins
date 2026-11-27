import { ReviewHttpError } from './errors';

export const DEFAULT_MAX_BODY_BYTES = 16384;

/** Reads a JSON body without buffering more than `maxBytes`. */
export async function readJsonBody(request: Request, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<unknown> {
  const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') throw new ReviewHttpError('JSON_REQUIRED', 415);
  const reader = request.body?.getReader();
  if (!reader) throw new ReviewHttpError('INVALID_JSON', 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new ReviewHttpError('BODY_TOO_LARGE', 413);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  chunks.reduce((offset, chunk) => { bytes.set(chunk, offset); return offset + chunk.byteLength; }, 0);
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new ReviewHttpError('INVALID_JSON', 400); }
}

import type { ReviewComment, ReviewStatus } from '../core/types';

export interface NewCommentPayload {
  pagePath: string;
  selector: string;
  elementText: string;
  xRatio: number;
  yRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  author: string;
  body: string;
}

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, { cache: 'no-store', credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const json = await response.json().catch(() => ({})) as { data?: T; error?: string };
  if (!response.ok) throw new Error(json.error ?? 'SERVICE_UNAVAILABLE');
  return json.data as T;
}

export function createClient(endpoint: string) {
  return {
    list: (pagePath: string) => call<ReviewComment[]>(`${endpoint}?path=${encodeURIComponent(pagePath)}`),
    create: (payload: NewCommentPayload) => call<ReviewComment>(endpoint, { method: 'POST', body: JSON.stringify(payload) }),
    setStatus: (id: string, status: ReviewStatus) => call<ReviewComment>(endpoint, { method: 'PATCH', body: JSON.stringify({ id, status }) }),
  };
}
export type ReviewClient = ReturnType<typeof createClient>;

// localStorage can be missing or throw (private mode, blocked site data): every access falls back silently.

export function readString(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeString(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* not remembered: the widget still works */ }
}

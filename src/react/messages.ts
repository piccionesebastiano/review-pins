import type { ReviewDevice } from '../core/types';

export interface ReviewMessages {
  comment: string;
  comments: string;
  cancel: string;
  close: string;
  save: string;
  saving: string;
  pickHint: string;
  dragToMove: string;
  dragHandle: string;
  hide: string;
  hideLabel: string;
  showLabel: (open: number) => string;
  newComment: string;
  commentField: string;
  nameField: string;
  commentTitle: (number: number | null) => string;
  pageComments: string;
  pinsLabel: string;
  pinLabel: (number: number, body: string) => string;
  showResolved: string;
  empty: string;
  markDone: string;
  reopen: string;
  bodyRequired: string;
  saveFailed: string;
  loadFailed: string;
  statusFailed: string;
  device: Record<ReviewDevice, string>;
  /** BCP 47 locale for dates. */
  dateLocale: string;
}

export const en: ReviewMessages = {
  comment: 'Comment',
  comments: 'Comments',
  cancel: 'Cancel',
  close: 'Close',
  save: 'Save',
  saving: 'Saving…',
  pickHint: 'Tap or click the element to comment on',
  dragToMove: 'Drag to move',
  dragHandle: 'Drag to move the toolbar',
  hide: 'Hide comments',
  hideLabel: 'Hide comments and show the full site',
  showLabel: open => `Show comments (${open} open). Drag to move.`,
  newComment: 'New comment',
  commentField: 'Comment',
  nameField: 'Your name (optional)',
  commentTitle: number => (number ? `Comment ${number}` : 'Comment'),
  pageComments: 'Comments on this page',
  pinsLabel: 'Comments on the page',
  pinLabel: (number, body) => `Comment ${number}: ${body}`,
  showResolved: 'Show resolved too',
  empty: 'No comments yet. Press “+ Comment” and tap a spot on the page.',
  markDone: 'Mark as resolved',
  reopen: 'Reopen',
  bodyRequired: 'Write the comment.',
  saveFailed: 'Comment not saved. Try again.',
  loadFailed: 'Comments not loaded. Reload the page.',
  statusFailed: 'Status not updated. Try again.',
  device: { mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop' },
  dateLocale: 'en-GB',
};

export const it: ReviewMessages = {
  comment: 'Commenta',
  comments: 'Commenti',
  cancel: 'Annulla',
  close: 'Chiudi',
  save: 'Salva',
  saving: 'Salvo…',
  pickHint: 'Tocca o clicca l’elemento da commentare',
  dragToMove: 'Trascina per spostare',
  dragHandle: 'Trascina per spostare la barra',
  hide: 'Nascondi i commenti',
  hideLabel: 'Nascondi i commenti e mostra il sito completo',
  showLabel: open => `Mostra i commenti (${open} aperti). Trascina per spostare.`,
  newComment: 'Nuovo commento',
  commentField: 'Commento',
  nameField: 'Il tuo nome (facoltativo)',
  commentTitle: number => (number ? `Commento ${number}` : 'Commento'),
  pageComments: 'Commenti della pagina',
  pinsLabel: 'Commenti sulla pagina',
  pinLabel: (number, body) => `Commento ${number}: ${body}`,
  showResolved: 'Mostra anche i risolti',
  empty: 'Nessun commento. Premi «+ Commenta» e tocca un punto della pagina.',
  markDone: 'Segna come risolto',
  reopen: 'Riapri',
  bodyRequired: 'Scrivi il commento.',
  saveFailed: 'Commento non salvato. Riprova.',
  loadFailed: 'Commenti non caricati. Ricarica la pagina.',
  statusFailed: 'Stato non aggiornato. Riprova.',
  device: { mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop' },
  dateLocale: 'it-IT',
};

export const locales = { en, it } as const;
export type ReviewLocale = keyof typeof locales;

export function resolveMessages(locale: ReviewLocale = 'en', overrides: Partial<ReviewMessages> = {}): ReviewMessages {
  return { ...locales[locale], ...overrides };
}

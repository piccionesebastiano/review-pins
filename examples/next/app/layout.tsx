import type { ReactNode } from 'react';
import { ReviewWidget } from 'review-pins/react';
import './site.css';

// The widget renders only in `next dev`; the API answers 404 elsewhere too.
const reviewing = process.env.NODE_ENV === 'development';

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}{reviewing && <ReviewWidget />}</body></html>;
}

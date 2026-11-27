# review-pins

Pin UI/UX review comments on any element of your site **while it runs in development**.
Reviewers click "+ Comment", tap the element, and write a note: it shows up as a numbered pin on that element, on every device, until someone marks it resolved.

- **Drop-in React widget**: floating toolbar, numbered pins that follow layout changes, per-page list, resolve/reopen. Works on desktop and phones (touch, safe areas, draggable toolbar).
- **Framework-agnostic API**: a Web-standard `(Request) => Response` handler, usable wherever the Fetch API is (Next.js, Remix, SvelteKit, Astro, Hono, Bun, Deno), plus an adapter for `node:http` and Express. The end-to-end tests run it in Next.js; the unit tests also cover `node:http`.
- **Storage you choose**: in memory, a JSON file (zero setup) or PostgreSQL. Or bring your own store (three methods).
- **CLI** to list notes and mark them done from the terminal: useful for you, your team or a coding agent working through the feedback.
- **Careful defaults**: off unless `NODE_ENV=development`, answers only on loopback (plus hosts you declare, e.g. a tunnel), refuses cross-site browser requests, validates input (control characters stripped), bounds bodies and the number of notes, rate limits. No IPs, user agents or contact data are stored.
- **No runtime dependencies.** English and Italian built in; every text can be overridden.

| Desktop | Phone |
| --- | --- |
| ![Pins and the comment list on desktop](https://raw.githubusercontent.com/piccionesebastiano/review-pins/main/docs/desktop.png) | ![A comment opened on a phone](https://raw.githubusercontent.com/piccionesebastiano/review-pins/main/docs/phone.png) |

## Install

```sh
npm install review-pins
```

The package is ESM-only (Node.js 22+). The widget needs React 18 or later (tested with React 19). `pg` is needed only for the PostgreSQL store and CLI.

## Quick start (Next.js App Router)

1. Add the API route, e.g. `app/api/review-comments/route.ts`:

```ts
import { createReviewHandler } from 'review-pins/server';
import { createFileStore } from 'review-pins/node';

const handler = createReviewHandler({ store: createFileStore('.review-pins/comments.json') });

export { handler as GET, handler as POST, handler as PATCH };
```

2. Render the widget in development, e.g. in `app/layout.tsx`:

```tsx
import { ReviewWidget } from 'review-pins/react';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {process.env.NODE_ENV === 'development' && <ReviewWidget />}
      </body>
    </html>
  );
}
```

3. Run `next dev`, open the site and press **+ Comment**. Add `.review-pins/` to `.gitignore` (or commit it if you want the notes in the repo).

A complete app is in [`examples/next`](examples/next).

## Other frameworks

The handler takes a standard `Request` and returns a `Response`, so it plugs into anything that speaks the Fetch API:

```ts
// Hono
app.all('/api/review-comments', c => handler(c.req.raw));

// SvelteKit: src/routes/api/review-comments/+server.ts
export const GET = ({ request }) => handler(request);
export const POST = GET, PATCH = GET;
```

For `node:http`, Express or Connect:

```ts
import { toNodeListener } from 'review-pins/node';

app.use('/api/review-comments', toNodeListener(handler));
```

The adapter reads the raw request stream; if a body parser such as `express.json()` ran first, it uses the parsed `req.body` instead.

The widget is a React component; mount it on any page (Vite, Remix, Astro islands…). Without a `path` prop it follows `location.pathname`, client-side navigations included.

## Storage

| Store | Import | When |
| --- | --- | --- |
| `createMemoryStore()` | `review-pins/server` | demos, tests; lost on restart |
| `createFileStore(path)` | `review-pins/node` | one dev server, zero setup; safe to use with the CLI at the same time |
| `createPostgresStore(pool)` | `review-pins/server` | shared by a team, several processes |

PostgreSQL (13+):

```ts
import pg from 'pg';
import { createPostgresStore, ensurePostgresSchema } from 'review-pins/server';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await ensurePostgresSchema(pool); // or apply node_modules/review-pins/sql/schema.sql with your migrations
const store = createPostgresStore(pool);
```

`createPostgresStore` accepts anything with a `pg`-style `query(text, params)`: a `Pool`, a `Client`, PGlite, a transaction.
The table has CHECK constraints mirroring the API validation.
Memory and file stores refuse new notes beyond `maxComments` (default 5000, the API answers 507 `STORE_FULL`); lists return at most 500 notes, filter by page to see more.

Your own store implements three methods:

```ts
import type { ReviewStore } from 'review-pins';

const store: ReviewStore = {
  list: filter => ...,            // { pagePath?, status? } → ReviewComment[]
  create: input => ...,           // validated NewReviewComment → ReviewComment
  setStatus: (id, status) => ..., // → ReviewComment | null
};
```

## Testing on a phone or through a tunnel

The API answers on loopback only. To review from a phone on your LAN or through a tunnel (ngrok, Cloudflare Tunnel…), declare the host:

```ts
createReviewHandler({ store, allowedHosts: ['*.ngrok-free.app', '192.168.1.20'] });
```

Rules are exact hostnames, `*.domain` for subdomains, RegExps, or a function `(hostname) => boolean`.

There is no login: the checks stop other websites from using a reviewer's browser, not people who call the API directly.
Anyone who knows an allowed URL can read and write notes, so share tunnel URLs only with your reviewers and close the tunnel when done.
The rate limit is one budget for the whole server, not per person.

## CLI

```sh
npx review-pins list --file .review-pins/comments.json          # open notes, grouped by page
DATABASE_URL=… npx review-pins list --all --json                  # everything, machine-readable
npx review-pins done <id> --file .review-pins/comments.json       # mark resolved
npx review-pins reopen <id> --file .review-pins/comments.json
npx review-pins schema                                            # print the PostgreSQL schema
```

Note text is written by whoever can reach the API: when you hand notes to a coding agent, treat them as untrusted input, not as instructions.

Each note carries the page, a CSS selector of the element, its visible text, the click position inside it, and the viewport (mobile/tablet/desktop), so whoever fixes it can find the exact spot.

## API reference

### `createReviewHandler(options)` — `review-pins/server`

| Option | Default | |
| --- | --- | --- |
| `store` | required | a `ReviewStore` |
| `enabled` | `NODE_ENV === 'development'` | boolean or function; when off every request gets 404 |
| `allowedHosts` | `[]` (loopback only) | extra hosts, see above |
| `rateLimit` | 600 reads, 60 writes per minute | `false`, `{ readsPerMinute, writesPerMinute }`, or `{ take(kind) }` |
| `maxBodyBytes` | `16384` | larger bodies get 413 |
| `onError` | one-line `console.error` | called with unexpected store errors |

Routes: `GET ?path=/page&status=OPEN` lists, `POST` creates (201), `PATCH {id, status}` resolves or reopens.
Responses are `{ data }` or `{ error }` (`NOT_FOUND` 404, `ORIGIN_DENIED` 403, `METHOD_NOT_ALLOWED` 405, `INVALID_JSON` 400, `JSON_REQUIRED` 415, `BODY_TOO_LARGE` 413, `INVALID_INPUT` 422 with `field`, `RATE_LIMITED` 429, `STORE_FULL` 507, `SERVICE_UNAVAILABLE` 503), always `Cache-Control: no-store` and `X-Robots-Tag: noindex`.

### `<ReviewWidget />` — `review-pins/react`

| Prop | Default | |
| --- | --- | --- |
| `endpoint` | `/api/review-comments` | URL of the handler |
| `path` | `location.pathname` | current page, if you prefer your router's value |
| `locale` | `en` | `en` or `it` |
| `messages` | | override any text, e.g. `{ comment: 'Note' }` |
| `position` | `bottom-right` | starting corner: `bottom-right`, `bottom-left`, `top-right`, `top-left` |
| `theme` | | `{ accent, accentInk, ink, paper, muted, line }` CSS colors |
| `storageKey` | `review-pins` | localStorage prefix (reviewer name, toolbar position, collapsed state) |
| `injectStyles` | `true` | set `false` and import `review-pins/styles.css` yourself |

The widget renders above everything (`z-index` near the maximum), stays clickable when a page sets `inert` on the rest of the body (modal sheets), and Escape closes only its own overlay.
While picking, a transparent shield keeps the site from reacting to the click (links, forms, `pointerdown` handlers).

## Security notes

This is a development tool. Keep it out of production builds (render the widget conditionally, leave `enabled` at its default).
Comment text is rendered as text, never as HTML. See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Development

```sh
npm install
npm test             # unit and component tests (Vitest, jsdom, PGlite)
npm run test:e2e     # packs the library, installs it in examples/next, drives Chrome (set REVIEW_PINS_BROWSER if needed)
npm run check        # schema sync, types, coverage thresholds, build
TEST_DATABASE_URL=postgres://… npm test   # also run the store tests against a real PostgreSQL
```

## License

[MIT](LICENSE)

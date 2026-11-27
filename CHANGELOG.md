# Changelog

## 0.1.0 — 2026-11-27

First public release.

- React widget: pick an element, write a note, numbered pins per page, list, resolve and reopen, draggable and collapsible toolbar, English and Italian texts, theming.
- Web-standard request handler with host and origin checks, validation, body limit and rate limit; `node:http`/Express adapter.
- Stores: memory, JSON file, PostgreSQL (schema included).
- CLI: `list`, `done`, `reopen`, `schema`; the file store locks across processes, so the CLI and the dev server can share a file.

// Keeps src/stores/postgres-schema.ts in step with sql/schema.sql. `--check` fails when they differ (CI).
import { readFileSync, writeFileSync } from 'node:fs';

const sql = readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
const target = new URL('../src/stores/postgres-schema.ts', import.meta.url);
const content = `// Generated from sql/schema.sql by scripts/sync-schema.mjs. Do not edit by hand.\nexport const POSTGRES_SCHEMA = ${JSON.stringify(sql)};\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== content) { console.error('postgres-schema.ts is out of date: run npm run sync-schema'); process.exit(1); }
} else writeFileSync(target, content);

import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: { index: 'src/core/index.ts', server: 'src/server/index.ts', node: 'src/node/index.ts', bin: 'src/bin.ts' },
    format: ['esm'], target: 'node20', dts: { entry: { index: 'src/core/index.ts', server: 'src/server/index.ts', node: 'src/node/index.ts' } },
    sourcemap: true, splitting: true, external: ['pg'],
  },
  {
    entry: { react: 'src/react/index.ts' },
    format: ['esm'], target: 'es2020', dts: true, sourcemap: true, external: ['react', 'react-dom', 'react/jsx-runtime'],
    // Client component marker for React Server Components frameworks (Next.js App Router).
    banner: { js: "'use client';" },
  },
]);

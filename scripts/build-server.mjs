// Bundles the production server (src/server/prod.ts) into one ESM file for Docker.
// better-sqlite3 stays external: it's a native module that ships in node_modules.
//
// The output sits two folders below the project root (dist/server/), the same depth
// as src/server/, so paths.ts still resolves ROOT_DIR, drizzle/ and dist/client/.
import { build } from 'esbuild'

await build({
  entryPoints: ['src/server/prod.ts'],
  outfile: 'dist/server/prod.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['better-sqlite3'],
  alias: { '@shared': './src/shared' },
  // Some bundled CommonJS deps call require() for Node built-ins.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
})

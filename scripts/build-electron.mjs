// Bundles the Electron main process (with the whole API server) into one CJS file.
// better-sqlite3 stays external: it's a native module that ships in node_modules.
import { build } from 'esbuild'

await build({
  entryPoints: ['electron/main.ts'],
  outfile: 'dist-electron/main.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'better-sqlite3'],
  alias: { '@shared': './src/shared' },
  sourcemap: true,
  logLevel: 'info',
})

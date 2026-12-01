import { defineConfig } from 'drizzle-kit'

// Used by `npm run db:generate` to turn schema.ts changes into SQL migrations.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
})

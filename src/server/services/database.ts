/**
 * Database export, restore, and reset operations.
 *
 * - Export uses SQLite's online backup API so it is safe while the app is
 *   running in WAL mode, then switches the exported copy to journal_mode=DELETE
 *   so the downloaded .db file is completely self-contained (no -wal/-shm needed).
 * - Restore validates and migrates the uploaded backup in a temp directory,
 *   then replaces all budget tables atomically inside a single transaction on
 *   the live DB while keeping users and sessions intact.
 * - Reset clears budget history (months, paydays, allocations, transactions,
 *   debts, imported files) and optionally keeps accounts, payees & categories,
 *   income sources, and Quicken import rules. Auth users/sessions are never touched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { asc, count, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import type { SQLiteInsertValue, SQLiteTable } from 'drizzle-orm/sqlite-core'

import type { DatabaseReset } from '@shared/schemas'
import type { DatabaseRestorePreview, DatabaseSummary, YearMonth } from '@shared/types'
import { schema, type DB } from '../db'
import {
  accounts,
  allocations,
  categories,
  debts,
  debtSnapshots,
  downloadedTransactions,
  importFiles,
  importRules,
  incomeSources,
  months,
  paydayIncome,
  paydays,
  payees,
  plaidItems,
  registerEntries,
  registerSplits,
  settings,
  transactions,
} from '../db/schema'
import { seedDefaults } from '../db/seed'

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0]
type Conn = DB | Tx
type SqliteClient = DB['$client']

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'ascii')
export const MAX_BACKUP_BYTES = 100 * 1024 * 1024 // 100 MB

/** Core tables present in every version of Budgeter (since 0000_init.sql). */
const REQUIRED_CORE_TABLES = [
  'accounts',
  'categories',
  'payees',
  'income_sources',
  'months',
  'paydays',
  'payday_income',
  'allocations',
  'transactions',
  'debts',
  'debt_snapshots',
  'settings',
] as const

const SNOWBALL_EXTRA_KEY = 'snowball.extraCents'
const QUICKEN_FALLBACK_KEY = 'quicken.fallbackPayeeId'

export class DatabaseBackupError extends Error {}

function rowCount(db: Conn, table: SQLiteTable): number {
  return db.select({ n: count() }).from(table).get()?.n ?? 0
}

/** Row counts for every budget table (excludes auth users/sessions). */
export function getDatabaseSummary(db: Conn): DatabaseSummary {
  return {
    accounts: rowCount(db, accounts),
    categories: rowCount(db, categories),
    payees: rowCount(db, payees),
    incomeSources: rowCount(db, incomeSources),
    months: rowCount(db, months),
    paydays: rowCount(db, paydays),
    allocations: rowCount(db, allocations),
    transactions: rowCount(db, transactions),
    debts: rowCount(db, debts),
    debtSnapshots: rowCount(db, debtSnapshots),
    importRules: rowCount(db, importRules),
    importFiles: rowCount(db, importFiles),
    registerEntries: rowCount(db, registerEntries),
    downloadedTransactions: rowCount(db, downloadedTransactions),
    plaidItems: rowCount(db, plaidItems),
  }
}

/**
 * Write a clean, self-contained SQLite backup to `destinationPath`.
 * Safe to call while the live database is in WAL mode.
 */
export async function backupSqliteToFile(sqlite: SqliteClient, destinationPath: string) {
  await sqlite.backup(destinationPath)

  // Convert the backup copy out of WAL mode and strip ephemeral login sessions
  // so the exported file is a standalone single .db file.
  const copy = new Database(destinationPath)
  try {
    const hasSessions = copy
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'")
      .get()
    if (hasSessions) {
      copy.exec('DELETE FROM sessions')
    }
    copy.pragma('journal_mode = DELETE')
  } finally {
    copy.close()
  }
}

/** Export the live database as a standalone SQLite Buffer. */
export async function exportDatabaseBuffer(sqlite: SqliteClient): Promise<Buffer> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'budgeter-export-'))
  const tempFile = path.join(tempDir, 'backup.db')
  try {
    await backupSqliteToFile(sqlite, tempFile)
    return fs.readFileSync(tempFile)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

/** Validate an uploaded SQLite backup, upgrade its schema if needed, and run `fn` on it. */
function withValidatedBackup<T>(
  buffer: Buffer,
  migrationsFolder: string | undefined,
  fn: (backupDb: DB) => T,
): T {
  if (buffer.byteLength === 0) {
    throw new DatabaseBackupError('Choose a .db backup file.')
  }
  if (buffer.byteLength > MAX_BACKUP_BYTES) {
    throw new DatabaseBackupError('That backup file is too large (maximum 100 MB).')
  }
  if (buffer.byteLength < SQLITE_HEADER.length || !buffer.subarray(0, SQLITE_HEADER.length).equals(SQLITE_HEADER)) {
    throw new DatabaseBackupError('This does not appear to be a valid SQLite database file.')
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'budgeter-restore-'))
  const tempFile = path.join(tempDir, 'upload.db')
  let backupSqlite: Database.Database | undefined

  try {
    fs.writeFileSync(tempFile, buffer)
    try {
      backupSqlite = new Database(tempFile)
      const check = backupSqlite.pragma('quick_check', { simple: true })
      if (check !== 'ok') {
        throw new DatabaseBackupError('This database file failed an integrity check and may be corrupted.')
      }
    } catch (e) {
      if (e instanceof DatabaseBackupError) throw e
      throw new DatabaseBackupError('Could not read that database file. It may be corrupted or not a SQLite backup.')
    }

    const existingTables = new Set(
      (backupSqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
        (r) => r.name,
      ),
    )
    const missing = REQUIRED_CORE_TABLES.filter((t) => !existingTables.has(t))
    if (missing.length > 0) {
      throw new DatabaseBackupError('This does not look like a Budgeter database backup.')
    }

    backupSqlite.pragma('foreign_keys = ON')
    const backupDb = drizzle(backupSqlite, { schema })

    if (migrationsFolder) {
      try {
        migrate(backupDb, { migrationsFolder })
      } catch {
        throw new DatabaseBackupError(
          'Could not upgrade this backup to the current schema. It may be corrupted or from an incompatible version.',
        )
      }
    }

    return fn(backupDb)
  } finally {
    backupSqlite?.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

/** Inspect an uploaded .db backup without modifying the live database. */
export function previewDatabaseRestore(buffer: Buffer, migrationsFolder?: string): DatabaseRestorePreview {
  return withValidatedBackup(buffer, migrationsFolder, (backupDb) => {
    const summary = getDatabaseSummary(backupDb)
    const monthRows = backupDb.select({ id: months.id }).from(months).orderBy(asc(months.id)).all()
    return {
      summary,
      firstMonth: (monthRows[0]?.id as YearMonth | undefined) ?? null,
      lastMonth: (monthRows.at(-1)?.id as YearMonth | undefined) ?? null,
    }
  })
}

function insertChunked<T extends SQLiteTable>(tx: Tx, table: T, rows: SQLiteInsertValue<T>[]) {
  const CHUNK = 100
  for (let i = 0; i < rows.length; i += CHUNK) {
    tx.insert(table)
      .values(rows.slice(i, i + CHUNK))
      .run()
  }
}

/**
 * Replace all budget tables in `db` with the contents of `buffer` in a single
 * atomic transaction. Preserves `users` and `sessions` on the current device.
 */
export function restoreDatabaseFromBuffer(
  db: DB,
  buffer: Buffer,
  migrationsFolder?: string,
): DatabaseSummary {
  return withValidatedBackup(buffer, migrationsFolder, (backupDb) => {
    // Read all budget tables from the validated backup before mutating the live DB.
    const data = {
      accounts: backupDb.select().from(accounts).all(),
      categories: backupDb.select().from(categories).all(),
      payees: backupDb.select().from(payees).all(),
      incomeSources: backupDb.select().from(incomeSources).all(),
      months: backupDb.select().from(months).all(),
      paydays: backupDb.select().from(paydays).all(),
      paydayIncome: backupDb.select().from(paydayIncome).all(),
      allocations: backupDb.select().from(allocations).all(),
      transactions: backupDb.select().from(transactions).all(),
      debts: backupDb.select().from(debts).all(),
      debtSnapshots: backupDb.select().from(debtSnapshots).all(),
      importRules: backupDb.select().from(importRules).all(),
      importFiles: backupDb.select().from(importFiles).all(),
      settings: backupDb.select().from(settings).all(),
      plaidItems: backupDb.select().from(plaidItems).all(),
      registerEntries: backupDb.select().from(registerEntries).all(),
      registerSplits: backupDb.select().from(registerSplits).all(),
      downloadedTransactions: backupDb.select().from(downloadedTransactions).all(),
    }

    return db.transaction((tx) => {
      // Delete children before parents to satisfy foreign keys.
      tx.delete(transactions).run()
      tx.delete(downloadedTransactions).run()
      tx.delete(registerSplits).run()
      tx.update(registerEntries).set({ transferEntryId: null }).run()
      tx.delete(registerEntries).run()
      tx.delete(allocations).run()
      tx.delete(paydayIncome).run()
      tx.delete(paydays).run()
      tx.delete(months).run()
      tx.delete(debtSnapshots).run()
      tx.delete(debts).run()
      tx.delete(importRules).run()
      tx.delete(importFiles).run()
      tx.delete(settings).run()
      tx.delete(incomeSources).run()
      tx.delete(payees).run()
      tx.delete(categories).run()
      tx.delete(accounts).run()
      // Bank connections come from the backup too: their tokens are encrypted
      // with this server's BUDGET_SECRET_KEY, so a backup from elsewhere just
      // shows them as needing to be linked again.
      tx.delete(plaidItems).run()

      // Insert parents before children, preserving all IDs.
      insertChunked(tx, plaidItems, data.plaidItems)
      insertChunked(tx, accounts, data.accounts)
      insertChunked(tx, categories, data.categories)
      insertChunked(tx, payees, data.payees)
      insertChunked(tx, incomeSources, data.incomeSources)
      insertChunked(tx, months, data.months)
      insertChunked(tx, paydays, data.paydays)
      insertChunked(tx, paydayIncome, data.paydayIncome)
      insertChunked(tx, allocations, data.allocations)
      // Transfer links point both ways, so entries go in first and get linked after.
      insertChunked(
        tx,
        registerEntries,
        data.registerEntries.map((e) => ({ ...e, transferEntryId: null })),
      )
      for (const e of data.registerEntries) {
        if (e.transferEntryId) tx.update(registerEntries).set({ transferEntryId: e.transferEntryId }).where(eq(registerEntries.id, e.id)).run()
      }
      insertChunked(tx, registerSplits, data.registerSplits)
      insertChunked(tx, downloadedTransactions, data.downloadedTransactions)
      insertChunked(tx, transactions, data.transactions)
      insertChunked(tx, debts, data.debts)
      insertChunked(tx, debtSnapshots, data.debtSnapshots)
      insertChunked(tx, importRules, data.importRules)
      insertChunked(tx, importFiles, data.importFiles)
      insertChunked(tx, settings, data.settings)

      return getDatabaseSummary(tx)
    })
  })
}

/**
 * Reset budget data. Always clears months, paydays, plans, actuals,
 * transactions, debts, and imported files. Setup items can be selectively kept.
 * Never deletes auth users or sessions.
 */
export function resetDatabase(db: DB, options: Required<DatabaseReset>): DatabaseSummary {
  const { keepAccounts, keepPayees, keepIncome, keepImportRules } = options
  const clearAll = !keepAccounts && !keepPayees && !keepIncome && !keepImportRules

  return db.transaction((tx) => {
    // 1. Always clear budget history, debts, and past imported CSV files.
    tx.delete(transactions).run()
    tx.delete(allocations).run()
    tx.delete(paydayIncome).run()
    tx.delete(paydays).run()
    tx.delete(months).run()
    tx.delete(debtSnapshots).run()
    tx.delete(debts).run()
    tx.delete(importFiles).run()
    // Register history goes too. Bank connections stay (they use up Plaid
    // connections; remove them on the Connections page), but their sync starts
    // over so downloads come back into the empty registers.
    tx.delete(downloadedTransactions).run()
    tx.delete(registerSplits).run()
    tx.update(registerEntries).set({ transferEntryId: null }).run()
    tx.delete(registerEntries).run()
    tx.update(plaidItems).set({ cursor: null }).run()

    // 2. Clean up settings (always clear debt snowball extra; clear fallback payee if payees cleared).
    if (clearAll) {
      tx.delete(settings).run()
    } else {
      tx.delete(settings).where(eq(settings.key, SNOWBALL_EXTRA_KEY)).run()
      if (!keepPayees) {
        tx.delete(settings).where(eq(settings.key, QUICKEN_FALLBACK_KEY)).run()
      }
    }

    // 3. Clean up Quicken import rules.
    if (!keepImportRules) {
      tx.delete(importRules).run()
    } else {
      if (!keepPayees) {
        tx.delete(importRules).where(eq(importRules.target, 'payee')).run()
      }
      if (!keepIncome) {
        tx.delete(importRules).where(eq(importRules.target, 'income')).run()
      }
    }

    // 4. Optional setup tables.
    if (!keepIncome) {
      tx.delete(incomeSources).run()
    }

    if (!keepPayees) {
      tx.delete(payees).run()
      tx.delete(categories).run()
      // Restore the starter categories so the app starts cleanly, just like a fresh DB.
      seedDefaults(tx)
    }

    if (!keepAccounts) {
      if (keepPayees) {
        tx.update(payees).set({ defaultAccountId: null }).run()
      }
      tx.delete(accounts).run()
    }

    return getDatabaseSummary(tx)
  })
}

/**
 * Database schema (SQLite via Drizzle ORM).
 *
 * Conventions:
 * - Money is always integer cents (`*Cents` columns). Never store floats.
 * - Dates are local calendar dates stored as 'YYYY-MM-DD' text.
 * - Months are identified by 'YYYY-MM' text.
 */
import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

const id = () => integer('id').primaryKey({ autoIncrement: true })
const createdAt = () =>
  text('created_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`)
const bool = (name: string) => integer(name, { mode: 'boolean' }).notNull().default(false)

/**
 * A bank connection made through Plaid Link (one login at one institution,
 * possibly several accounts). The access token is encrypted with
 * BUDGET_SECRET_KEY (see server/secrets.ts) and never leaves the server.
 */
export const plaidItems = sqliteTable('plaid_items', {
  id: id(),
  itemId: text('item_id').notNull().unique(),
  accessTokenEnc: text('access_token_enc').notNull(),
  institutionId: text('institution_id'),
  institutionName: text('institution_name'),
  /** /transactions/sync cursor; null = start from the beginning. */
  cursor: text('cursor'),
  status: text('status', { enum: ['ok', 'login_required', 'error'] })
    .notNull()
    .default('ok'),
  lastError: text('last_error'),
  lastSyncedAt: text('last_synced_at'),
  /** The item's accounts as Plaid last listed them (JSON PlaidLinkedAccount[] without accountId). */
  accountsJson: text('accounts_json'),
  createdAt: createdAt(),
})

/** Bank accounts and cards that bills get paid from (spreadsheet column T). Each has a register. */
export const accounts = sqliteTable('accounts', {
  id: id(),
  name: text('name').notNull().unique(),
  type: text('type', { enum: ['checking', 'savings', 'credit', 'loan', 'cash'] })
    .notNull()
    .default('checking'),
  sortOrder: integer('sort_order').notNull().default(0),
  archived: bool('archived'),
  /** Bank name, for display ("Chase", "Apple Card"). */
  institution: text('institution'),
  /** Last digits of the account number, as the bank shows them. */
  mask: text('mask'),
  /** The register starts here: downloads dated earlier are ignored. Null = no cutover (keep all). */
  registerStartDate: text('register_start_date'),
  /** Balance on registerStartDate, before any register entry (account sign: card debt is negative). */
  openingBalanceCents: integer('opening_balance_cents').notNull().default(0),
  plaidItemId: integer('plaid_item_id').references(() => plaidItems.id, { onDelete: 'set null' }),
  plaidAccountId: text('plaid_account_id').unique(),
  /** Identity of the account in QFX/OFX files (bank id + account id), remembered after the first import. */
  ofxAccountKey: text('ofx_account_key').unique(),
  /** Balance the bank last reported (account sign) and when. */
  bankBalanceCents: integer('bank_balance_cents'),
  bankBalanceAt: text('bank_balance_at'),
  createdAt: createdAt(),
})

/** Groups of payees: Savings, Housing, Utilities, ... */
export const categories = sqliteTable('categories', {
  id: id(),
  name: text('name').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
  archived: bool('archived'),
  createdAt: createdAt(),
})

/** A budget line: a bill, an expense bucket, or a sinking fund. */
export const payees = sqliteTable(
  'payees',
  {
    id: id(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    name: text('name').notNull().unique(),
    defaultAccountId: integer('default_account_id').references(() => accounts.id, {
      onDelete: 'set null',
    }),
    /** Typical amount, used by "fill from defaults". Per month or per payday (see defaultMode). */
    defaultAmountCents: integer('default_amount_cents').notNull().default(0),
    /**
     * 'monthly' = split one amount across paydays (rent); 'per_payday' = same
     * amount every payday (groceries); 'periodic' = due every N months
     * (car taxes yearly, auto insurance every 6 months); 'goal' = a savings
     * goal (vacation): defaultAmountCents is the goal, no set contribution.
     */
    defaultMode: text('default_mode', { enum: ['monthly', 'per_payday', 'periodic', 'goal'] })
      .notNull()
      .default('monthly'),
    /** Periodic bills: how often, in months (3, 4, 6 or 12). */
    intervalMonths: integer('interval_months').notNull().default(12),
    /** Periodic bills: one month it's due (1-12); it repeats every intervalMonths. Day comes from dueDay. */
    dueMonth: integer('due_month'),
    /**
     * Periodic bills: 'save' = set aside amount/interval each month (a sinking
     * fund); 'lump' = plan it all in the months it's due. (Column predates
     * 'periodic', hence the name.)
     */
    billPlan: text('yearly_plan', { enum: ['save', 'lump'] })
      .notNull()
      .default('save'),
    /** Savings goals: optional date to have the goal saved by. */
    goalDate: text('goal_date'),
    /** Day of month the bill is due (1-31), used to decide which paydays fund it. */
    dueDay: integer('due_day'),
    /** Sinking fund: planned = contribution, actual = spending from the fund. */
    isFund: bool('is_fund'),
    fundOpeningCents: integer('fund_opening_cents').notNull().default(0),
    fundOpeningDate: text('fund_opening_date'),
    notes: text('notes'),
    sortOrder: integer('sort_order').notNull().default(0),
    archived: bool('archived'),
    createdAt: createdAt(),
  },
  (t) => [index('payees_category_idx').on(t.categoryId)],
)

/** A person's paycheck with its schedule. */
export const incomeSources = sqliteTable('income_sources', {
  id: id(),
  name: text('name').notNull().unique(),
  amountCents: integer('amount_cents').notNull().default(0),
  frequency: text('frequency', { enum: ['weekly', 'biweekly', 'none'] })
    .notNull()
    .default('weekly'),
  /** Any one real pay date; the schedule repeats from here. */
  anchorDate: text('anchor_date'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
})

/** A budgeted month. */
export const months = sqliteTable('months', {
  id: text('id').primaryKey(), // 'YYYY-MM'
  notes: text('notes'),
  createdAt: createdAt(),
})

/** A payday inside a month (a column in the spreadsheet). */
export const paydays = sqliteTable(
  'paydays',
  {
    id: id(),
    monthId: text('month_id')
      .notNull()
      .references(() => months.id, { onDelete: 'cascade' }),
    date: text('date').notNull().unique(),
    /**
     * Set when the payday was moved (e.g. paid early for a holiday): the date
     * the pay schedule had it on. Can be in the next/previous month; the
     * payday still belongs to monthId.
     */
    scheduledDate: text('scheduled_date'),
    /**
     * Money carried over from earlier paychecks, typed by hand. Adds to what
     * this payday has to assign (negative = overspent), but isn't income.
     */
    rolloverCents: integer('rollover_cents').notNull().default(0),
    notes: text('notes'),
    createdAt: createdAt(),
  },
  (t) => [index('paydays_month_idx').on(t.monthId)],
)

/** Expected and actual pay from one income source on one payday. */
export const paydayIncome = sqliteTable(
  'payday_income',
  {
    id: id(),
    paydayId: integer('payday_id')
      .notNull()
      .references(() => paydays.id, { onDelete: 'cascade' }),
    incomeSourceId: integer('income_source_id')
      .notNull()
      .references(() => incomeSources.id, { onDelete: 'cascade' }),
    expectedCents: integer('expected_cents').notNull().default(0),
    actualCents: integer('actual_cents'),
  },
  (t) => [uniqueIndex('payday_income_unique').on(t.paydayId, t.incomeSourceId)],
)

/** Planned (and quick-entered actual) amount for a payee on a payday. */
export const allocations = sqliteTable(
  'allocations',
  {
    id: id(),
    paydayId: integer('payday_id')
      .notNull()
      .references(() => paydays.id, { onDelete: 'cascade' }),
    payeeId: integer('payee_id')
      .notNull()
      .references(() => payees.id, { onDelete: 'cascade' }),
    plannedCents: integer('planned_cents').notNull().default(0),
    /** Quick actual. Ignored when transactions exist for this payee + payday. */
    actualCents: integer('actual_cents'),
    /** Overrides the payee's default account for this allocation. */
    accountId: integer('account_id').references((): AnySQLiteColumn => accounts.id, {
      onDelete: 'set null',
    }),
    note: text('note'),
  },
  (t) => [uniqueIndex('allocations_unique').on(t.paydayId, t.payeeId)],
)

/** An individual purchase or payment. Rolls up into the allocation's actual. */
export const transactions = sqliteTable(
  'transactions',
  {
    id: id(),
    date: text('date').notNull(),
    paydayId: integer('payday_id')
      .notNull()
      .references(() => paydays.id, { onDelete: 'cascade' }),
    payeeId: integer('payee_id')
      .notNull()
      .references(() => payees.id, { onDelete: 'cascade' }),
    accountId: integer('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** Positive = money out. Negative = refund. */
    amountCents: integer('amount_cents').notNull(),
    memo: text('memo'),
    /** Where an imported transaction came from ('quicken'); null if typed in. */
    source: text('source'),
    /** The source's identity for the row, so re-imports don't duplicate it. */
    externalId: text('external_id'),
    /** The source's category for the row (e.g. Quicken "Shopping:Clothing"), for review. */
    sourceCategory: text('source_category'),
    /** The source's payee for the row (e.g. Quicken "Petco"), so a fix can become a rule. */
    sourcePayee: text('source_payee'),
    /**
     * Set when this row is the budget posting of a register split. Such rows
     * are written only by services/register.ts; null = legacy/budget-only row.
     */
    splitId: integer('split_id')
      .unique()
      .references((): AnySQLiteColumn => registerSplits.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('transactions_external_unique').on(t.source, t.externalId),
    index('transactions_payday_idx').on(t.paydayId),
    index('transactions_payee_idx').on(t.payeeId),
    index('transactions_date_idx').on(t.date),
  ],
)

/**
 * One line in an account register (Quicken-style). Amounts use the bank's
 * sign: negative = money out of the account / a card charge.
 *
 * reviewStatus mirrors Quicken's icons:
 *   manual   typed in by hand, no download yet       (orange pencil)
 *   matched  a download matched it, not yet accepted (blue pencil)
 *   new      created from a download, not accepted   (blue dot)
 *   reviewed accepted                                (no icon)
 */
export const registerEntries = sqliteTable(
  'register_entries',
  {
    id: id(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    /** Who the money went to/came from (Quicken's "payee"; not a budget line). */
    payeeName: text('payee_name').notNull().default(''),
    amountCents: integer('amount_cents').notNull(),
    checkNumber: text('check_number'),
    memo: text('memo'),
    reviewStatus: text('review_status', { enum: ['manual', 'matched', 'new', 'reviewed'] })
      .notNull()
      .default('manual'),
    cleared: text('cleared', { enum: ['uncleared', 'cleared', 'reconciled'] })
      .notNull()
      .default('uncleared'),
    /** The other side of a transfer between two of your accounts. */
    transferEntryId: integer('transfer_entry_id').references((): AnySQLiteColumn => registerEntries.id, {
      onDelete: 'set null',
    }),
    /** The bank withdrew the download behind a reviewed entry; shown as a warning. */
    bankRemoved: bool('bank_removed'),
    createdAt: createdAt(),
  },
  (t) => [
    index('register_entries_account_date_idx').on(t.accountId, t.date),
    index('register_entries_review_idx').on(t.reviewStatus),
  ],
)

/** How an entry's amount is categorized. Splits always add up to the entry. */
export const registerSplits = sqliteTable(
  'register_splits',
  {
    id: id(),
    entryId: integer('entry_id')
      .notNull()
      .references(() => registerEntries.id, { onDelete: 'cascade' }),
    /** Account sign, like the entry. */
    amountCents: integer('amount_cents').notNull(),
    /** budget = a budget line (payee); income = a paycheck; transfer = to/from another account. */
    kind: text('kind', { enum: ['budget', 'income', 'transfer', 'uncategorized'] })
      .notNull()
      .default('uncategorized'),
    payeeId: integer('payee_id').references(() => payees.id, { onDelete: 'set null' }),
    incomeSourceId: integer('income_source_id').references(() => incomeSources.id, { onDelete: 'set null' }),
    transferAccountId: integer('transfer_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    memo: text('memo'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('register_splits_entry_idx').on(t.entryId)],
)

/**
 * A transaction as the bank sent it (Plaid or a QFX/OFX file). Kept apart
 * from register entries so a match can be undone without losing either side.
 */
export const downloadedTransactions = sqliteTable(
  'downloaded_transactions',
  {
    id: id(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['plaid', 'ofx'] }).notNull(),
    /** Plaid transaction_id or OFX FITID. */
    externalId: text('external_id').notNull(),
    date: text('date').notNull(),
    /** Account sign: negative = money out. */
    amountCents: integer('amount_cents').notNull(),
    name: text('name').notNull().default(''),
    merchantName: text('merchant_name'),
    /** The bank's category (Plaid personal_finance_category), for rules. */
    bankCategory: text('bank_category'),
    checkNumber: text('check_number'),
    raw: text('raw'),
    entryId: integer('entry_id').references(() => registerEntries.id, { onDelete: 'set null' }),
    removedAt: text('removed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('downloaded_unique').on(t.source, t.accountId, t.externalId),
    index('downloaded_entry_idx').on(t.entryId),
  ],
)

/** A debt in the snowball. */
export const debts = sqliteTable('debts', {
  id: id(),
  name: text('name').notNull().unique(),
  minPaymentCents: integer('min_payment_cents').notNull().default(0),
  /** Interest rate in basis points (e.g. 2499 = 24.99%). Optional. */
  aprBps: integer('apr_bps'),
  /** Payments to this payee reduce the debt balance. */
  payeeId: integer('payee_id').references(() => payees.id, { onDelete: 'set null' }),
  paidOffDate: text('paid_off_date'),
  sortOrder: integer('sort_order').notNull().default(0),
  archived: bool('archived'),
  createdAt: createdAt(),
})

/** A known balance for a debt on a date (like a block on the Debt Snowball tab). */
export const debtSnapshots = sqliteTable(
  'debt_snapshots',
  {
    id: id(),
    debtId: integer('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    balanceCents: integer('balance_cents').notNull(),
  },
  (t) => [uniqueIndex('debt_snapshots_unique').on(t.debtId, t.date)],
)

/**
 * Remembered mapping from an import's labels to budget lines, e.g. Quicken
 * category "Food:Groceries" -> payee Groceries. A 'payee' rule (Quicken
 * payee name) wins over a 'category' rule.
 */
export const importRules = sqliteTable(
  'import_rules',
  {
    id: id(),
    /** 'quicken' (CSV import) or 'bank' (Plaid/QFX downloads). */
    source: text('source').notNull(),
    kind: text('kind', { enum: ['category', 'payee'] }).notNull(),
    /** Loose key of the label (lowercase alphanumerics). */
    key: text('key').notNull(),
    /** The label as it appeared, for display. */
    label: text('label').notNull(),
    /** 'transfer' (bank rules only): targetId is an account id. */
    target: text('target', { enum: ['payee', 'income', 'ignore', 'transfer'] }).notNull(),
    /** Payee id, income source id or account id, depending on target. */
    targetId: integer('target_id'),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [uniqueIndex('import_rules_unique').on(t.source, t.kind, t.key)],
)

/** Each imported file, kept so its mappings can be adjusted and re-imported later. */
export const importFiles = sqliteTable('import_files', {
  id: id(),
  source: text('source').notNull(), // 'quicken'
  fileName: text('file_name').notNull(),
  csv: text('csv').notNull(),
  dateFrom: text('date_from').notNull(),
  dateTo: text('date_to').notNull(),
  rowCount: integer('row_count').notNull(),
  transactionCount: integer('transaction_count').notNull(),
  importedAt: createdAt(),
})

/** Simple key/value app settings. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

/** Local user account (currently single-account). */
export const users = sqliteTable('users', {
  id: id(),
  username: text('username').notNull().unique(),
  /** Password hash formatted as `scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>`. */
  passwordHash: text('password_hash').notNull(),
  createdAt: createdAt(),
})

/** Active browser sessions (cookie holds the raw token; DB stores its SHA-256 hex digest). */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Epoch milliseconds when this session expires. */
    expiresAt: integer('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
)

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

/** Bank accounts and cards that bills get paid from (spreadsheet column T). */
export const accounts = sqliteTable('accounts', {
  id: id(),
  name: text('name').notNull().unique(),
  type: text('type', { enum: ['checking', 'savings', 'credit', 'loan', 'cash'] })
    .notNull()
    .default('checking'),
  sortOrder: integer('sort_order').notNull().default(0),
  archived: bool('archived'),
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
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('transactions_external_unique').on(t.source, t.externalId),
    index('transactions_payday_idx').on(t.paydayId),
    index('transactions_payee_idx').on(t.payeeId),
    index('transactions_date_idx').on(t.date),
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
    source: text('source').notNull(), // 'quicken'
    kind: text('kind', { enum: ['category', 'payee'] }).notNull(),
    /** Loose key of the label (lowercase alphanumerics). */
    key: text('key').notNull(),
    /** The label as it appeared, for display. */
    label: text('label').notNull(),
    target: text('target', { enum: ['payee', 'income', 'ignore'] }).notNull(),
    /** Payee id or income source id, depending on target. */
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

/** A person's login. Everyone who can sign in shares the one budget; there are no roles. */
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

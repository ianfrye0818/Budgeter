/**
 * Shapes returned by the API. Kept by hand (not inferred from the DB schema)
 * so the client never depends on server code.
 */
import type { ISODate, YearMonth } from './dates'
import type { Frequency } from './paydays'

export const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'loan', 'cash'] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export type Account = {
  id: number
  name: string
  type: AccountType
  sortOrder: number
  archived: boolean
  institution: string | null
  mask: string | null
  /** The register starts here; earlier downloads are ignored. */
  registerStartDate: ISODate | null
  /** Balance on registerStartDate (account sign: card debt is negative). */
  openingBalanceCents: number
  plaidItemId: number | null
  plaidAccountId: string | null
  ofxAccountKey: string | null
  /** What the bank last reported, and when. */
  bankBalanceCents: number | null
  bankBalanceAt: string | null
}

export const DEFAULT_MODES = ['monthly', 'per_payday', 'periodic', 'goal'] as const
/**
 * 'monthly' = one amount split across paydays; 'per_payday' = same amount every payday;
 * 'periodic' = due every N months; 'goal' = a savings goal with no set contribution (D79).
 */
export type DefaultMode = (typeof DEFAULT_MODES)[number]

/** How often a periodic bill comes due. All divide 12, so the due months repeat every year. */
export const BILL_INTERVALS = [3, 4, 6, 12] as const
export type BillInterval = (typeof BILL_INTERVALS)[number]

export const BILL_PLANS = ['save', 'lump'] as const
/** Periodic bills: 'save' = amount/interval every month into a fund; 'lump' = the whole amount in the months it's due. */
export type BillPlan = (typeof BILL_PLANS)[number]

export type Category = {
  id: number
  name: string
  sortOrder: number
  archived: boolean
}

export type Payee = {
  id: number
  categoryId: number
  name: string
  defaultAccountId: number | null
  defaultAmountCents: number
  defaultMode: DefaultMode
  dueDay: number | null
  /** Periodic bills: every how many months. */
  intervalMonths: number
  /** Periodic bills: one month it's due, 1-12 (it repeats every intervalMonths). */
  dueMonth: number | null
  billPlan: BillPlan
  /** Savings goals: when to have it saved by (optional). */
  goalDate: ISODate | null
  isFund: boolean
  fundOpeningCents: number
  fundOpeningDate: ISODate | null
  notes: string | null
  sortOrder: number
  archived: boolean
}

export const FREQUENCIES = ['weekly', 'biweekly', 'none'] as const satisfies readonly Frequency[]

export type IncomeSource = {
  id: number
  name: string
  amountCents: number
  frequency: Frequency
  anchorDate: ISODate | null
  active: boolean
  sortOrder: number
}

export type { Frequency, ISODate, YearMonth }

// ---- Monthly plan --------------------------------------------------------

export type PaydayIncome = {
  incomeSourceId: number
  expectedCents: number
  actualCents: number | null
}

export type PlanPayday = {
  id: number
  date: ISODate
  /** Set when the payday was moved off its scheduled date (holiday pay). */
  scheduledDate: ISODate | null
  /** Carried over from earlier paychecks; adds to left to assign, not income. */
  rolloverCents: number
  notes: string | null
  income: PaydayIncome[]
}

export type PlanAllocation = {
  paydayId: number
  payeeId: number
  plannedCents: number
  /** Quick-entered actual (ignored when txnCount > 0). */
  actualCents: number | null
  /** Overrides the payee's default account. */
  accountId: number | null
  note: string | null
  /** Sum and count of transactions logged against this payee + payday. */
  txnCents: number
  txnCount: number
}

export type MonthPlan = {
  month: { id: YearMonth; notes: string | null }
  paydays: PlanPayday[]
  allocations: PlanAllocation[]
  incomeSources: IncomeSource[]
  categories: Category[]
  /** Active payees plus archived ones that have data this month. */
  payees: Payee[]
}

export type MonthListItem = {
  id: YearMonth
  paydayCount: number
  incomeCents: number
  plannedCents: number
}

export type Transaction = {
  id: number
  date: ISODate
  paydayId: number
  /** Date of the payday whose money paid for this. */
  paydayDate: ISODate
  payeeId: number
  accountId: number | null
  amountCents: number
  memo: string | null
  /** Category in the source it was imported from (e.g. Quicken), if any. */
  sourceCategory: string | null
  /** Payee name in the source it was imported from, if any. */
  sourcePayee: string | null
}

export type MonthTrend = {
  month: YearMonth
  expectedIncomeCents: number
  receivedCents: number
  plannedCents: number
  spentCents: number
  /** Pay received minus spent. */
  netCents: number
  /** True once any actual (spending or income) has been entered. */
  hasActuals: boolean
}

/** What a sinking fund carries into a month (D78). */
export type FundCarried = { payeeId: number; carriedCents: number }

export type Fund = {
  payeeId: number
  name: string
  categoryId: number
  archived: boolean
  openingCents: number
  openingDate: ISODate | null
  contributedCents: number
  spentCents: number
  balanceCents: number
  projectedCents: number
  months: { month: YearMonth; contributedCents: number; spentCents: number; endBalanceCents: number }[]
}

export type DebtSnapshot = { id: number; date: ISODate; balanceCents: number }

export type Debt = {
  id: number
  name: string
  minPaymentCents: number
  aprBps: number | null
  payeeId: number | null
  paidOffDate: ISODate | null
  archived: boolean
  sortOrder: number
  snapshots: DebtSnapshot[]
  /** Latest snapshot minus linked payments since. */
  balanceCents: number
  /** Date of the snapshot the balance starts from. */
  balanceAsOf: ISODate | null
  paidSinceCents: number
  /** Earliest snapshot, for progress. */
  startingBalanceCents: number
}

// ---- Spreadsheet import --------------------------------------------------

export type ImportPreview = {
  months: { id: YearMonth; sheet: string; paydays: number; incomeCents: number; plannedCents: number; exists: boolean }[]
  categories: { total: number; new: number }
  accounts: { total: number; new: number }
  payees: { total: number; new: number }
  funds: string[]
  debts: { name: string; balanceCents: number; minPaymentCents: number; exists: boolean }[]
  warnings: string[]
}

export type ImportResult = {
  monthsCreated: YearMonth[]
  monthsReplaced: YearMonth[]
  monthsSkipped: YearMonth[]
  categoriesCreated: number
  accountsCreated: number
  payeesCreated: number
  debtsCreated: number
  snapshotsAdded: number
}

// ---- Quicken actuals import ---------------------------------------------

/** What a Quicken category or payee maps to. */
export type ImportTarget = { target: 'payee' | 'income' | 'ignore'; targetId: number | null }

export type ImportRule = {
  kind: 'category' | 'payee'
  key: string
  label: string
  /** 'clear' forgets a remembered rule. */
  target: ImportTarget['target'] | 'clear'
  targetId: number | null
}

export type ActualsPreview = {
  rowCount: number
  columns: Record<string, string>
  skipped: { line: number; reason: string }[]
  /** Months the file covers and whether they've been started in the app. */
  months: { id: YearMonth; started: boolean; rows: number; outCents: number; inCents: number }[]
  /** First and last transaction date in the file (re-imports replace this range). */
  range: { from: ISODate; to: ISODate } | null
  categories: {
    key: string
    label: string
    count: number
    /** Money out (positive) and in, in cents. */
    outCents: number
    inCents: number
    /** Saved rule from an earlier import, if any. */
    rule: ImportTarget | null
    /** Best guess when there's no saved rule. */
    suggestion: ImportTarget | null
  }[]
  payees: {
    key: string
    label: string
    /** Categories this payee appears under in the file. */
    categories: string[]
    count: number
    netCents: number
    rule: ImportTarget | null
    suggestion: ImportTarget | null
  }[]
  /** Quicken account names and the app account they match (by name), if any. */
  accounts: { label: string; accountId: number | null }[]
  /** Quicken transactions already imported for this date range (would be replaced). */
  previouslyImported: number
  /** Payee that catches spending in unmapped categories (remembered), or null to skip it. */
  fallbackPayeeId: number | null
}

/** A file imported earlier (its CSV is fetched separately, to re-open it). */
export type ImportFile = {
  id: number
  fileName: string
  dateFrom: ISODate
  dateTo: ISODate
  rowCount: number
  transactionCount: number
  /** "YYYY-MM-DD HH:MM:SS" in UTC. */
  importedAt: string
}

export type ActualsResult = {
  transactionsCreated: number
  transactionsReplaced: number
  incomeUpdated: number
  ignored: number
  /** Unmapped rows that were skipped (deposits, or everything when there's no catch-all). */
  unmapped: number
  /** Unmapped spending sent to the catch-all payee. */
  fallbackRows: number
  fallbackCents: number
  fallbackCategories: string[]
  /** Rows in months that haven't been started, or with no payday to land on. */
  skipped: { line: number; reason: string }[]
}

// ---- Auth ----------------------------------------------------------------

export type AuthUser = {
  id: number
  username: string
}

export type AuthStatus = {
  authEnabled: boolean
  needsSetup: boolean
  authenticated: boolean
  user: AuthUser | null
}

// ---- Database backup, restore & reset ------------------------------------

export type DatabaseSummary = {
  accounts: number
  categories: number
  payees: number
  incomeSources: number
  months: number
  paydays: number
  allocations: number
  transactions: number
  debts: number
  debtSnapshots: number
  importRules: number
  importFiles: number
  registerEntries: number
  downloadedTransactions: number
  plaidItems: number
}

export type DatabaseRestorePreview = {
  summary: DatabaseSummary
  firstMonth: YearMonth | null
  lastMonth: YearMonth | null
}

export type DatabaseResetResult = {
  summary: DatabaseSummary
}

// ---- Account registers ------------------------------------------------------

/**
 * Quicken-style review state of a register entry:
 *   manual   typed in, no download yet          (orange pencil)
 *   matched  a download matched it, not accepted (blue pencil)
 *   new      created from a download, not accepted (blue dot)
 *   reviewed accepted                           (no icon)
 */
export const REVIEW_STATUSES = ['manual', 'matched', 'new', 'reviewed'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

export const CLEARED_STATES = ['uncleared', 'cleared', 'reconciled'] as const
export type ClearedState = (typeof CLEARED_STATES)[number]

/** budget = a budget line (payee); income = a paycheck; transfer = another of your accounts. */
export const SPLIT_KINDS = ['budget', 'income', 'transfer', 'uncategorized'] as const
export type SplitKind = (typeof SPLIT_KINDS)[number]

export type RegisterSplit = {
  id: number
  /** Account sign, like the entry. */
  amountCents: number
  kind: SplitKind
  payeeId: number | null
  incomeSourceId: number | null
  transferAccountId: number | null
  memo: string | null
}

/** The bank's version of a transaction, as downloaded. */
export type DownloadedTransaction = {
  id: number
  accountId: number
  source: 'plaid' | 'ofx'
  date: ISODate
  amountCents: number
  name: string
  merchantName: string | null
  bankCategory: string | null
  checkNumber: string | null
  removed: boolean
}

export type RegisterEntry = {
  id: number
  accountId: number
  date: ISODate
  payeeName: string
  /** Account sign: negative = money out / card charge. */
  amountCents: number
  checkNumber: string | null
  memo: string | null
  reviewStatus: ReviewStatus
  cleared: ClearedState
  transferEntryId: number | null
  bankRemoved: boolean
  splits: RegisterSplit[]
  download: DownloadedTransaction | null
}

export type RegisterRow = RegisterEntry & { runningBalanceCents: number }

/** A payee name used before, with how it was last categorized (for QuickFill). */
export type MemorizedPayee = {
  name: string
  amountCents: number
  split: Pick<RegisterSplit, 'kind' | 'payeeId' | 'incomeSourceId' | 'transferAccountId'> | null
}

export type RegisterBalances = {
  openingCents: number
  /** Opening plus every entry. */
  registerCents: number
  /** Opening plus cleared and reconciled entries. */
  clearedCents: number
  /** Opening plus reconciled entries. */
  reconciledCents: number
  bankCents: number | null
  bankAt: string | null
}

export type RegisterView = {
  account: Account
  entries: RegisterRow[]
  balances: RegisterBalances
}

export type ReviewItem = RegisterEntry & { accountName: string }

export type ReviewList = {
  entries: ReviewItem[]
  counts: { manual: number; matched: number; new: number; bankRemoved: number }
}

/** An entry that a download could be matched to by hand. */
export type MatchCandidate = Pick<RegisterEntry, 'id' | 'date' | 'payeeName' | 'amountCents' | 'checkNumber' | 'memo'>

export type IngestResult = {
  created: number
  matched: number
  duplicates: number
  updated: number
  removed: number
  /** Dated before the account's register start date. */
  beforeStart: number
}

// ---- QFX / OFX import -------------------------------------------------------

export type OfxPreviewAccount = {
  /** Identity of the account in the file (bank id + account id). */
  key: string
  /** Last 4 of the account id, for display. */
  mask: string
  type: 'bank' | 'credit'
  rowCount: number
  range: { from: ISODate; to: ISODate } | null
  /** The Budgeter account this file account maps to, if known. */
  accountId: number | null
  /** Rows already imported before. */
  duplicates: number
  /** Rows dated before the mapped account's register start date. */
  beforeStart: number
  ledgerBalanceCents: number | null
}

export type OfxPreview = {
  accounts: OfxPreviewAccount[]
  error?: string
}

// ---- Plaid ------------------------------------------------------------------

export type PlaidItemStatus = 'ok' | 'login_required' | 'error'

export type PlaidLinkedAccount = {
  plaidAccountId: string
  name: string
  mask: string | null
  type: string
  subtype: string | null
  /** Current balance as Plaid last reported it (account sign: card debt is negative). */
  balanceCents: number | null
  /** Budgeter account it feeds, if mapped. */
  accountId: number | null
}

export type PlaidItem = {
  id: number
  institutionName: string | null
  status: PlaidItemStatus
  lastError: string | null
  lastSyncedAt: string | null
  accounts: PlaidLinkedAccount[]
}

export type PlaidStatus = {
  enabled: boolean
  /** Why Plaid is off (missing settings), when it is. */
  reason: string | null
  items: PlaidItem[]
}

export type PlaidSyncResult = IngestResult & { items: number; errors: string[] }

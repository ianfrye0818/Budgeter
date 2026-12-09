/**
 * The few Plaid calls Budgeter makes, behind a small interface so tests can
 * use a fake and the Mac app (which doesn't use Plaid) doesn't bundle the SDK
 * unless prod.ts passes a real one in.
 *
 * Costs: transactions are billed per connected item per month. Budgeter
 * never calls /accounts/balance/get (billed per call) or
 * /transactions/refresh; balances come with /transactions/sync.
 */
export type PlaidAccount = {
  account_id: string
  name: string
  official_name?: string | null
  mask?: string | null
  type: string
  subtype?: string | null
  balances: { current?: number | null; available?: number | null; iso_currency_code?: string | null }
}

export type PlaidTransaction = {
  transaction_id: string
  account_id: string
  /** Positive = money out of the account (for cards too). */
  amount: number
  date: string
  authorized_date?: string | null
  name?: string | null
  merchant_name?: string | null
  pending: boolean
  check_number?: string | null
  personal_finance_category?: { primary?: string; detailed?: string } | null
}

export type PlaidSyncPage = {
  added: PlaidTransaction[]
  modified: PlaidTransaction[]
  removed: { transaction_id: string; account_id?: string }[]
  accounts: PlaidAccount[]
  next_cursor: string
  has_more: boolean
}

export interface PlaidGateway {
  createLinkToken(opts: { accessToken?: string; redirectUri?: string | null }): Promise<string>
  exchangePublicToken(publicToken: string): Promise<{ accessToken: string; itemId: string }>
  getAccounts(accessToken: string): Promise<PlaidAccount[]>
  syncTransactions(accessToken: string, cursor: string | null): Promise<PlaidSyncPage>
  removeItem(accessToken: string): Promise<void>
}

/** A Plaid API error with its error_code (e.g. ITEM_LOGIN_REQUIRED). Never carries the secret. */
export class PlaidApiError extends Error {
  readonly code: string | null
  constructor(message: string, code: string | null) {
    super(message)
    this.code = code
  }
}

/** Errors that mean you need to sign in to the bank again (Link update mode). */
export const RELINK_CODES = new Set(['ITEM_LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'PENDING_DISCONNECT', 'ACCESS_NOT_GRANTED', 'INVALID_CREDENTIALS'])

export const PLAID_ENVS = ['sandbox', 'production'] as const
export type PlaidEnv = (typeof PLAID_ENVS)[number]

export type PlaidConfig = { clientId: string; secret: string; env: PlaidEnv }

/** History to ask for when linking. Anything before an account's register start date is ignored anyway. */
const DAYS_REQUESTED = 730

/** The real gateway, using the official SDK (loaded only when this is called). */
export async function createPlaidGateway(config: PlaidConfig): Promise<PlaidGateway> {
  const { PlaidClient, PlaidEnvironment, PlaidError } = await import('plaid')
  const client = new PlaidClient({
    environment: config.env === 'production' ? PlaidEnvironment.Production : PlaidEnvironment.Sandbox,
    clientId: config.clientId,
    secret: config.secret,
    timeoutInSeconds: 60,
    maxRetries: 2,
  })

  async function call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (e) {
      if (e instanceof PlaidError) {
        const body = (e.body ?? {}) as { error_code?: string; error_message?: string; display_message?: string | null }
        throw new PlaidApiError(body.display_message || body.error_message || `Plaid request failed (${e.statusCode ?? 'network'})`, body.error_code ?? null)
      }
      throw new PlaidApiError(e instanceof Error ? e.message : 'Plaid request failed', null)
    }
  }

  return {
    createLinkToken: ({ accessToken, redirectUri }) =>
      call(async () => {
        const res = await client.link.createToken({
          client_name: 'Budgeter',
          language: 'en',
          country_codes: ['US'],
          // One household login: a fixed id, nothing personal sent to Plaid.
          user: { client_user_id: 'budgeter-household' },
          ...(accessToken ? { access_token: accessToken } : { products: ['transactions'], transactions: { days_requested: DAYS_REQUESTED } }),
          ...(redirectUri ? { redirect_uri: redirectUri } : {}),
        })
        return res.link_token
      }),
    exchangePublicToken: (publicToken) =>
      call(async () => {
        const res = await client.item.exchangePublicToken({ public_token: publicToken })
        return { accessToken: res.access_token, itemId: res.item_id }
      }),
    getAccounts: (accessToken) =>
      call(async () => (await client.accounts.get({ access_token: accessToken })).accounts as PlaidAccount[]),
    syncTransactions: (accessToken, cursor) =>
      call(async () => {
        const res = await client.transactions.sync({ access_token: accessToken, ...(cursor ? { cursor } : {}), count: 500 })
        return res as unknown as PlaidSyncPage
      }),
    removeItem: (accessToken) =>
      call(async () => {
        await client.item.remove({ access_token: accessToken })
      }),
  }
}

/**
 * Plaid settings from the environment. Bank connections stay off (with a
 * reason the Connections page shows) until all of these are set:
 *
 *   PLAID_CLIENT_ID, PLAID_SECRET   from the Plaid dashboard
 *   PLAID_ENV                       production (default) or sandbox
 *   BUDGET_SECRET_KEY               32+ random characters; encrypts bank logins at rest
 *   PLAID_REDIRECT_URI              optional; https://<host>/plaid/oauth, needed for OAuth banks
 *   PLAID_SYNC_HOURS                optional; how often the server downloads (default 6)
 */
import { createPlaidGateway, PLAID_ENVS, type PlaidEnv, type PlaidGateway } from './plaid-client'
import { MIN_SECRET_KEY_LENGTH } from './secrets'
import type { PlaidSetup } from './services/plaid'

export const DEFAULT_SYNC_HOURS = 6

type Env = Record<string, string | undefined>

/** Check the settings without creating a client. */
export function readPlaidEnv(env: Env):
  | { ok: true; clientId: string; secret: string; plaidEnv: PlaidEnv; secretKey: string; redirectUri: string | null; syncHours: number }
  | { ok: false; reason: string } {
  const clientId = env.PLAID_CLIENT_ID?.trim()
  const secret = env.PLAID_SECRET?.trim()
  if (!clientId || !secret) return { ok: false, reason: 'Set PLAID_CLIENT_ID and PLAID_SECRET on the server to connect banks.' }
  const plaidEnv = (env.PLAID_ENV?.trim() || 'production') as PlaidEnv
  if (!PLAID_ENVS.includes(plaidEnv)) return { ok: false, reason: `PLAID_ENV must be ${PLAID_ENVS.join(' or ')}.` }
  const secretKey = env.BUDGET_SECRET_KEY ?? ''
  if (secretKey.length < MIN_SECRET_KEY_LENGTH) {
    return { ok: false, reason: `Set BUDGET_SECRET_KEY to at least ${MIN_SECRET_KEY_LENGTH} random characters (it encrypts bank logins).` }
  }
  const redirectUri = env.PLAID_REDIRECT_URI?.trim() || null
  if (redirectUri && plaidEnv === 'production' && !redirectUri.startsWith('https://')) {
    return { ok: false, reason: 'PLAID_REDIRECT_URI must be an https:// address in production.' }
  }
  const hours = Number(env.PLAID_SYNC_HOURS ?? DEFAULT_SYNC_HOURS)
  return { ok: true, clientId, secret, plaidEnv, secretKey, redirectUri, syncHours: Number.isFinite(hours) && hours >= 1 ? hours : DEFAULT_SYNC_HOURS }
}

export async function plaidSetupFromEnv(env: Env, makeGateway: typeof createPlaidGateway = createPlaidGateway) {
  const cfg = readPlaidEnv(env)
  if (!cfg.ok) return { setup: { disabled: cfg.reason } satisfies PlaidSetup, syncHours: DEFAULT_SYNC_HOURS }
  const gateway: PlaidGateway = await makeGateway({ clientId: cfg.clientId, secret: cfg.secret, env: cfg.plaidEnv })
  return { setup: { gateway, secretKey: cfg.secretKey, redirectUri: cfg.redirectUri } satisfies PlaidSetup, syncHours: cfg.syncHours }
}

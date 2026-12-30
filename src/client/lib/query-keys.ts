/** Every TanStack Query key in one place, so invalidation is consistent. */
export const qk = {
  auth: ['auth'] as const,
  householdUsers: ['household-users'] as const,
  accounts: ['accounts'] as const,
  categories: ['categories'] as const,
  payees: ['payees'] as const,
  incomeSources: ['income-sources'] as const,
  months: ['months'] as const,
  plan: (month: string) => ['plan', month] as const,
  transactions: (filters: object = {}) => ['transactions', filters] as const,
  results: (month: string) => ['results', month] as const,
  trends: ['trends'] as const,
  funds: ['funds'] as const,
  debts: ['debts'] as const,
  databaseSummary: ['database-summary'] as const,
}

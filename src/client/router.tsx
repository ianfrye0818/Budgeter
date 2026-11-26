import { createBrowserRouter } from 'react-router'

import { AccountsPage } from '@/features/accounts/accounts-page'
import { IncomePage } from '@/features/income/income-page'
import { PayeesPage } from '@/features/payees/payees-page'
import { PlanPage } from '@/features/plan/plan-page'
import { TransactionsPage } from '@/features/transactions/transactions-page'
import { Placeholder } from '@/routes/placeholder'
import { RootLayout } from '@/routes/root-layout'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    children: [
      { index: true, element: <Placeholder title="Dashboard" description="This month at a glance." /> },
      { path: 'budget/:month?', element: <PlanPage /> },
      { path: 'transactions/:month?', element: <TransactionsPage /> },
      { path: 'results/:month?', element: <Placeholder title="Results" description="How the month came out, plan vs actual." /> },
      { path: 'funds', element: <Placeholder title="Sinking Funds" description="Money set aside that carries month to month." /> },
      { path: 'debts', element: <Placeholder title="Debt Snowball" description="Pay off debts smallest balance first." /> },
      { path: 'payees', element: <PayeesPage /> },
      { path: 'accounts', element: <AccountsPage /> },
      { path: 'income', element: <IncomePage /> },
      { path: 'import', element: <Placeholder title="Import" description="Bring in your existing spreadsheet." /> },
    ],
  },
])

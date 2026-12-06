import { createBrowserRouter } from 'react-router'

import { AccountsPage } from '@/features/accounts/accounts-page'
import { BackupPage } from '@/features/backup/backup-page'
import { DashboardPage } from '@/features/dashboard/dashboard-page'
import { DebtsPage } from '@/features/debts/debts-page'
import { FundsPage } from '@/features/funds/funds-page'
import { ImportPage } from '@/features/import/import-page'
import { IncomePage } from '@/features/income/income-page'
import { PayeesPage } from '@/features/payees/payees-page'
import { PlanPage } from '@/features/plan/plan-page'
import { ResultsPage } from '@/features/results/results-page'
import { TransactionsPage } from '@/features/transactions/transactions-page'
import { NotFound } from '@/routes/not-found'
import { RootLayout } from '@/routes/root-layout'
import { RouteError } from '@/routes/route-error'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      {
        // Pages render inside the layout, so a crash keeps the sidebar.
        errorElement: <RouteError />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'budget/:month?', element: <PlanPage /> },
          { path: 'transactions/:month?', element: <TransactionsPage /> },
          { path: 'results/:month?', element: <ResultsPage /> },
          { path: 'funds', element: <FundsPage /> },
          { path: 'debts', element: <DebtsPage /> },
          { path: 'payees', element: <PayeesPage /> },
          { path: 'accounts', element: <AccountsPage /> },
          { path: 'income', element: <IncomePage /> },
          { path: 'import', element: <ImportPage /> },
          { path: 'backup', element: <BackupPage /> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
])

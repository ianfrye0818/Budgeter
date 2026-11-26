import { createBrowserRouter } from 'react-router'

import { Placeholder } from '@/routes/placeholder'
import { RootLayout } from '@/routes/root-layout'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    children: [
      { index: true, element: <Placeholder title="Dashboard" description="This month at a glance." /> },
      { path: 'budget/:month?', element: <Placeholder title="Weekly Plan" description="Give every dollar of every payday a job." /> },
      { path: 'transactions', element: <Placeholder title="Transactions" description="What you actually spent." /> },
      { path: 'results/:month?', element: <Placeholder title="Results" description="How the month came out, plan vs actual." /> },
      { path: 'funds', element: <Placeholder title="Sinking Funds" description="Money set aside that carries month to month." /> },
      { path: 'debts', element: <Placeholder title="Debt Snowball" description="Pay off debts smallest balance first." /> },
      { path: 'payees', element: <Placeholder title="Payees" description="Categories and the bills/expenses in them." /> },
      { path: 'accounts', element: <Placeholder title="Accounts" description="Bank accounts and cards bills are paid from." /> },
      { path: 'income', element: <Placeholder title="Income" description="Who gets paid, how much, and how often." /> },
      { path: 'import', element: <Placeholder title="Import" description="Bring in your existing spreadsheet." /> },
    ],
  },
])

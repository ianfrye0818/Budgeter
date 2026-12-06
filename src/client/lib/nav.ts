import {
  ArrowLeftRight,
  BarChart3,
  CalendarRange,
  CreditCard,
  Database,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = { to: string; label: string; icon: LucideIcon }

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Budget',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/budget', label: 'Weekly Plan', icon: CalendarRange },
      { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
      { to: '/results', label: 'Results', icon: BarChart3 },
    ],
  },
  {
    label: 'Track',
    items: [
      { to: '/funds', label: 'Sinking Funds', icon: PiggyBank },
      { to: '/debts', label: 'Debt Snowball', icon: CreditCard },
    ],
  },
  {
    label: 'Setup',
    items: [
      { to: '/payees', label: 'Payees', icon: Users },
      { to: '/accounts', label: 'Accounts', icon: Landmark },
      { to: '/income', label: 'Income', icon: Wallet },
      { to: '/import', label: 'Import', icon: FileSpreadsheet },
      { to: '/backup', label: 'Backup & Reset', icon: Database },
    ],
  },
]

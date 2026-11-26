import {
  ArrowLeftRight,
  BarChart3,
  CalendarRange,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { NavLink, useLocation } from 'react-router'

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'

type NavItem = { to: string; label: string; icon: LucideIcon }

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
    ],
  },
]

function isActive(pathname: string, to: string) {
  return to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
}

export function AppSidebar() {
  const { pathname } = useLocation()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <NavLink to="/">
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <Wallet className="size-4" />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">Budgeter</span>
                  <span className="truncate text-xs text-muted-foreground">Weekly zero budget</span>
                </div>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive(pathname, item.to)}
                      tooltip={item.label}
                    >
                      <NavLink to={item.to}>
                        <item.icon />
                        <span>{item.label}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}

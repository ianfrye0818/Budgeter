import { createContext, useContext } from 'react'

export type Theme = 'light' | 'dark' | 'system'

/** Shared with the inline no-flash script in index.html. */
export const THEME_STORAGE_KEY = 'budgeter-theme'

type ThemeContextValue = {
  theme: Theme
  resolvedTheme: 'light' | 'dark'
  setTheme: (theme: Theme) => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}

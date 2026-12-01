import { createCrudHooks } from '@/lib/crud'
import { qk } from '@/lib/query-keys'
import type { CategoryCreate, CategoryUpdate, PayeeCreate, PayeeUpdate } from '@shared/schemas'
import type { Category, Payee } from '@shared/types'

export const categoryHooks = createCrudHooks<Category, CategoryCreate, CategoryUpdate>(qk.categories, '/categories')
export const payeeHooks = createCrudHooks<Payee, PayeeCreate, PayeeUpdate>(qk.payees, '/payees')

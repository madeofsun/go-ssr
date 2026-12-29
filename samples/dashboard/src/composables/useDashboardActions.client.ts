import { inject, provide, type InjectionKey } from 'vue'
import type { useNavigation } from './useNavigation.client'

type Navigation = ReturnType<typeof useNavigation>
type DashboardActions = Pick<Navigation, 'visit' | 'selectRange' | 'togglePrivacy' | 'compare' | 'clearComparison'> & {
  open: (dialog: 'allocation' | 'filter') => void
  openAsset: (symbol: string) => void
  retryChart: () => void
  exportCurrent: () => void
}

const dashboardActions: InjectionKey<DashboardActions> = Symbol('dashboard actions')

export const provideDashboardActions = (actions: DashboardActions) => {
  provide(dashboardActions, actions)
  return actions
}

export const useDashboardActions = () => {
  const actions = inject(dashboardActions)
  if (!actions) throw new Error('Dashboard actions require the dashboard layout')
  return actions
}

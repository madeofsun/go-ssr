import { onScopeDispose, type Ref } from 'vue'
import { Routine, type RoutineController } from '@go-ssr/runtime/async'
import {
  loadDashboard,
  loadPerformance,
  type Portfolio,
  type PortfolioQuery,
  type Position,
} from '../core/portfolio.go'
import { usePortfolioStore } from '../stores/portfolio.go'
import { createPortfolioEdits, type Order } from '../core/portfolio.client'

export const usePortfolio = (status: Ref<string>) => {
  const portfolio = usePortfolioStore()
  const edits = createPortfolioEdits()
  let snapshot = { ...portfolio.model }
  let pending: RoutineController | undefined
  onScopeDispose(() => pending?.cancel())

  const applyEdits = () => {
    portfolio.applySnapshot(edits.apply(snapshot))
  }

  const record = (order: Order) => {
    edits.record(order)
    applyEdits()
  }

  const toggle = (position: Position) => {
    edits.toggle(position)
    applyEdits()
  }

  // A new navigation supersedes both a previous navigation and a chart retry.
  const refresh = async (kind: 'chart' | 'loading', load: (ctx: RoutineController) => Promise<Portfolio | null>) => {
    pending?.cancel()
    const ctx = Routine.createContext()
    pending = ctx
    status.value = kind

    let next: Portfolio | null
    try {
      next = await load(ctx)
    } catch {
      next = null
    }

    if (ctx.cancelled) return
    pending = undefined
    status.value = next ? '' : 'failed'
    if (!next) return

    snapshot = next
    applyEdits()
  }

  const reload = (query: PortfolioQuery) => {
    return refresh('loading', ctx => Routine.run(ctx, loadDashboard, query))
  }

  const retryChart = () => {
    if (status.value) return
    return refresh('chart', async ctx => {
      const trend = await Routine.run(ctx, loadPerformance, snapshot.selectedRange)
      return { ...snapshot, trend }
    })
  }

  return { reload, retryChart, record, toggle }
}

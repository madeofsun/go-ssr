import { onScopeDispose, type Ref } from 'vue'
import { Routine, type RoutineController } from '@vue-go/runtime/async'
import { loadDashboard, loadPerformance, type Portfolio, type PortfolioQuery, type Position } from '../core/portfolio.go'
import { createPortfolioEdits, type Order } from '../core/portfolio.client'

export function usePortfolio(model: Ref<Portfolio>, status: Ref<string>) {
  const edits = createPortfolioEdits()
  let snapshot = { ...model.value }
  let pending: RoutineController | undefined
  onScopeDispose(() => pending?.cancel())

  // Keep the latest view choices, including changes made while loading.
  function applyEdits() {
    const { page, filter, hidden, drawer, unread, compared } = model.value
    const data = edits.apply(snapshot)
    model.value = { ...data, page, filter, hidden, drawer, unread, compared }
  }

  function record(order: Order) {
    edits.record(order)
    applyEdits()
  }

  function toggle(position: Position) {
    edits.toggle(position)
    applyEdits()
  }

  // A new navigation supersedes both a previous navigation and a chart retry.
  async function refresh(kind: 'chart' | 'loading', load: (ctx: RoutineController) => Promise<Portfolio | null>) {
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

  function reload(query: PortfolioQuery) {
    return refresh('loading', ctx => Routine.run(ctx, loadDashboard, query))
  }

  function retryChart() {
    if (status.value) return
    return refresh('chart', async ctx => {
      const trend = await Routine.run(ctx, loadPerformance, snapshot.selectedRange)
      return { ...snapshot, trend }
    })
  }

  return { reload, retryChart, record, toggle }
}

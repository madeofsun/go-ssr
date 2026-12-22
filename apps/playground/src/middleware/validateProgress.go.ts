import { defineRouteMiddleware } from '@vue-go/runtime/router'
import { useCounterStore } from '../stores/counter.go'

export default defineRouteMiddleware(async (to) => {
  const shelf = to.params.shelf
  if (shelf === undefined) return false

  const counter = useCounterStore()
  if (to.query.requireGoal === '1' && !counter.reachedGoal) return false

  const section = to.params.section
  if (section !== undefined && section !== 'unread') {
    return { name: 'progress', params: { shelf } }
  }
  return true
})

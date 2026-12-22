import { defineRouteMiddleware } from '@vue-go/runtime/router'

export default defineRouteMiddleware(async (to) => {
  if (to.path === '/library') return '/reading'
  return true
})

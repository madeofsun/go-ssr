import { defineRouteMiddleware } from '@go-ssr/runtime/router'

// The server allows a direct visit. Only the browser can see a fragment.
export default defineRouteMiddleware(async (to, from) => {
  if (import.meta.env.SSR) return to.query.preview !== '1'
  if (from === undefined) return to.fullPath !== '/#blocked'
  return to.query.preview === '1'
})

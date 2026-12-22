import { defineRouteMiddleware } from '@vue-go/runtime/router'

export default defineRouteMiddleware(async (to, from) => {
  if (import.meta.env.SSR) return true
  // A document contains the data for one shelf. Changing shelves requires
  // a fresh request, including when navigating between two detail pages.
  if (from && from.params.shelf !== to.params.shelf) return false
  return true
})

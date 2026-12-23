import { createMemoryHistory } from 'vue-router'
import { renderToString } from 'vue/server-renderer'
import { createApp, createNavigation } from './app'
import type { Book, ReadingList } from '../src/core/reading.go'

type BookInput = { [K in keyof Book]?: Book[K] | null }

// Project the fixture onto the same public fields used by Go before rendering
// or serializing it. A TypeScript annotation alone does not remove extra keys.
export const publicState = ({ books = [] }: { books?: readonly BookInput[] }): ReadingList => {
  if (!Array.isArray(books)) throw new TypeError('Expected an array of books')
  return {
    books: books.map(({ id, title, author, rating, read }) => {
      if (
        (id != null && typeof id !== 'string') ||
        (title != null && typeof title !== 'string') ||
        (read != null && typeof read !== 'boolean') ||
        (author != null && typeof author !== 'string') ||
        (rating != null && typeof rating !== 'number')
      )
        throw new TypeError('Invalid book field')
      return {
        id: id ?? '',
        title: title ?? '',
        read: read ?? false,
        ...(author == null ? {} : { author }),
        ...(rating == null ? {} : { rating }),
      }
    }),
  }
}

// Resolve exactly once, before reading any page data. Reuse the same
// request-local router and Pinia instances during component setup.
export const navigate = async (url: string, signal?: AbortSignal) => {
  decodeURIComponent(url.split('?')[0]!)
  const navigation = createNavigation(createMemoryHistory(), undefined, signal)
  const { router } = navigation
  const failure = await router.push(url)
  if (failure) return { status: 403 } as const
  const route = router.currentRoute.value
  if (!route.matched.length) return { status: 404 } as const
  if (route.redirectedFrom) return { status: 302, location: route.fullPath } as const
  const params: Record<string, string | string[]> = route.params
  const { shelf, id } = params
  if (typeof shelf !== 'string') return { status: 404 } as const
  return {
    status: 200,
    name: route.name,
    shelf,
    id,
    async render(state: ReadingList) {
      const html = await renderToString(createApp(state, navigation))
      return { html, stores: navigation.pinia.state.value }
    },
  } as const
}

export const renderPage = async (state: ReadingList, path = '/reading') => {
  const page = await navigate(path)
  if (page.status !== 200) throw new Error(`Navigation returned ${page.status} for ${path}`)
  return page.render(state)
}

export const render = async (state: ReadingList, path = '/reading') => {
  return (await renderPage(state, path)).html
}

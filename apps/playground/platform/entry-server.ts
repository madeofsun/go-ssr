import { createMemoryHistory, createRouterMatcher } from 'vue-router'
import { renderToString } from 'vue/server-renderer'
import { createApp } from './app'
import { routes } from 'vue-router/auto-routes'
import type { Book, ReadingList } from '../src/core/reading.go'

type BookInput = { [K in keyof Book]?: Book[K] | null }

// Project the fixture onto the same public fields used by Go before rendering
// or serializing it. A TypeScript annotation alone does not remove extra keys.
export function publicState({ books = [] }: { books?: readonly BookInput[] }): ReadingList {
  if (!Array.isArray(books)) throw new TypeError('Expected an array of books')
  return {
    books: books.map(({ id, title, author, rating, read }) => {
      if ((id != null && typeof id !== 'string') || (title != null && typeof title !== 'string') ||
          (read != null && typeof read !== 'boolean') || (author != null && typeof author !== 'string') ||
          (rating != null && typeof rating !== 'number')) throw new TypeError('Invalid book field')
      return {
        id: id ?? '', title: title ?? '', read: read ?? false,
        ...(author == null ? {} : { author }),
        ...(rating == null ? {} : { rating }),
      }
    }),
  }
}

const matcher = createRouterMatcher(routes, { strict: true, sensitive: true })

export function matchPath(path: string) {
  const match = matcher.resolve({ path }, { path: '/', name: undefined, params: {}, matched: [], meta: {} })
  if (!match.name) return
  // Reject malformed escapes consistently, including optional and catch-all params.
  decodeURIComponent(path)
  const { shelf, id } = match.params
  if (typeof shelf !== 'string') return
  return { name: match.name, shelf: decodeURIComponent(shelf), id: typeof id === 'string' ? decodeURIComponent(id) : undefined }
}

export async function renderPage(state: ReadingList, path = '/reading') {
  const { app, pinia, router } = createApp(state, createMemoryHistory())
  await router.push(path)
  await router.isReady()
  const html = await renderToString(app)
  return { html, stores: pinia.state.value }
}

export async function render(state: ReadingList, path = '/reading') {
  return (await renderPage(state, path)).html
}

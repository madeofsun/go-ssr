import { renderToString } from 'vue/server-renderer'
import { createApp } from './app'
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

export async function renderPage(state: ReadingList) {
  const { app, pinia } = createApp(state)
  const html = await renderToString(app)
  return { html, stores: pinia.state.value }
}

export async function render(state: ReadingList) {
  return (await renderPage(state)).html
}

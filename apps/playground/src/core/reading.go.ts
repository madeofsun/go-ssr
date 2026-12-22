export interface Book {
  readonly id: string
  readonly title: string
  readonly author?: string
  readonly rating?: number
  readonly read: boolean
}

export interface ReadingList {
  readonly books: readonly Book[]
}

export interface ShelfProps {
  readonly shelf: string
  readonly books: readonly Book[]
}

export function visibleBooks(books: readonly Book[], unreadOnly: boolean): readonly Book[] {
  return unreadOnly ? books.filter(book => !book.read) : books
}

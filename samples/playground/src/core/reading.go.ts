export type Book = {
  readonly id: string
  readonly title: string
  readonly author?: string
  readonly rating?: number
  readonly read: boolean
}

export type ReadingList = {
  readonly books: readonly Book[]
}

export type ShelfProps = {
  readonly shelf: string
  readonly books: readonly Book[]
}

export const visibleBooks = (books: readonly Book[], unreadOnly: boolean): readonly Book[] => {
  return unreadOnly ? books.filter(book => !book.read) : books
}

import { defineQueryOptions } from '@pinia/colada'

const load = async (): Promise<string> => {
  if (!import.meta.env.SSR) throw Error('Hydration fetched a fresh query')
  return 'from Go'
}

export const greeting = defineQueryOptions(() => ({
  key: ['hello', '</script>&'],
  query: () => load(),
  staleTime: 60000,
}))

import { defineQueryOptions } from '@pinia/colada'

const load = async (target: string): Promise<string> => {
  if (!import.meta.env.SSR && target === 'Go') throw Error('Hydration fetched a fresh query')
  return 'from ' + target
}

export const greeting = defineQueryOptions((target: string) => ({
  key: ['hello', '</script>&', target],
  query: () => load(target),
  staleTime: 60000,
}))

import { defineQueryOptions } from '@pinia/colada'
import { defineQuery } from '@go-ssr/runtime/data'

type GreetingInput = { target: string }
type Greeting = { label: string }
export const loadGreeting = defineQuery<GreetingInput, Greeting>('/api/greeting')

export const load = async (target: string): Promise<string> => {
  const result = await loadGreeting({ target })
  if (result.label === 'private loader error') throw Error('private loader error')
  return result.label
}

export const greeting = defineQueryOptions((target: string) => ({
  key: ['hello', '</script>&', target],
  query: () => load(target),
  staleTime: 0,
}))

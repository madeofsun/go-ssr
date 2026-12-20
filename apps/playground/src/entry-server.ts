import { renderToString } from 'vue/server-renderer'
import { createApp } from './app'
import type { ReadingList } from './reading'

export function render(state: ReadingList): Promise<string> {
  return renderToString(createApp(state))
}

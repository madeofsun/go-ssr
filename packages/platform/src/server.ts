import { renderToString, type SSRContext } from 'vue/server-renderer'
import type { Navigation, RenderOptions } from './index.js'

// Render with the same Pinia and router that already ran the route guards.
export const renderPage = async (navigation: Navigation, options?: RenderOptions) => {
  const context: SSRContext = {}
  const html = await renderToString(navigation.create(true, options), context)
  return { html, stores: navigation.pinia.state.value, teleports: context.teleports ?? {} }
}

// Match encoding/json in Go, including escaping embedded script terminators.
const script = (id: string, value: unknown) => {
  const json = JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
  return `<script type="application/json" id="${id}">${json}</script>`
}

export const stateScripts = (stores: object, state?: unknown, setup?: object) =>
  (state === undefined ? '' : script('state', state)) +
  script('pinia-state', stores) +
  (setup === undefined ? '' : script('setup-data', setup))

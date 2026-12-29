import type { LoaderState } from './navigation.js'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { orderHead } from './head.js'
import { renderToString, type SSRContext } from 'vue/server-renderer'
import type { Navigation, QuerySnapshot, RenderOptions } from './index.js'

type Hydration = {
  stores: Record<string, object>
  queries: QuerySnapshot[]
}

type ServerRenderOptions = RenderOptions & {
  serializeStores?: boolean
  dehydrate?: (state: Hydration) => void
}

// Render with the same Pinia and router that already ran the route guards.
export const renderPage = async (navigation: Navigation, options?: ServerRenderOptions) => {
  const context: SSRContext = {}
  const head = orderHead(createHead({ disableDefaults: true, hooks: {} }))
  const html = await renderToString(navigation.create(true, options).use(head), context)
  const plugins = await navigation.collectPluginState?.()
  const state: Hydration = {
    stores: { ...navigation.pinia.state.value },
    queries: navigation.queries.snapshot(),
  }
  for (const id of navigation.queries.storeIds) delete state.stores[id]
  options?.dehydrate?.(state)
  const { stores, queries } = state
  const setup = context.pendingQueries ? { ...options?.setup, ...context.pendingQueries } : options?.setup

  return {
    html,
    head: await renderSSRHead(head),
    stores,
    queries,
    teleports: context.teleports ?? {},
    stateScripts: (state?: unknown, loaders?: readonly LoaderState[]) =>
      stateScripts(options?.serializeStores === false ? undefined : stores, state, setup, queries, plugins, loaders),
  }
}

// Match encoding/json in Go, including escaping embedded script terminators.
const script = (id: string, value: unknown) => {
  const json = JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
  return `<script type="application/json" id="${id}">${json}</script>`
}

export const stateScripts = (
  stores: object | undefined,
  state?: unknown,
  setup?: object,
  queries?: QuerySnapshot[],
  plugins?: Record<string, unknown>,
  loaders?: readonly LoaderState[],
) => {
  return (
    (state === undefined ? '' : script('state', state)) +
    (stores === undefined ? '' : script('pinia-state', stores)) +
    (queries?.length ? script('colada-state', queries) : '') +
    (loaders?.length ? script('loader-state', loaders) : '') +
    (setup === undefined ? '' : script('setup-data', setup)) +
    (stores === undefined || (plugins && Object.keys(plugins).length) ? script('plugin-state', plugins ?? {}) : '')
  )
}

import type { RouteRecordName } from 'vue-router'
import { renderPage as renderVue } from '@go-ssr/platform-vue/server'
import { plugins } from '../.go-ssr/templates/registrations.server'
import { createDashboard } from './app'
import { portfolioQueryOptions, type Portfolio } from '../src/core/portfolio.go'

const app = createDashboard(plugins)

export const renderPage = async (initialState: Portfolio, setup?: Record<string, unknown>) => {
  const { filter, compared, hidden, drawer, ...data } = initialState
  const { page, selectedRange: range } = data
  const { key } = portfolioQueryOptions({ page, range })
  if (!key.every((segment): segment is string => typeof segment === 'string')) {
    throw new Error('Invalid portfolio query key')
  }

  const navigation = await app.navigate(
    { name: page as RouteRecordName, query: { range } },
    { stores: { portfolio: { model: initialState } }, queries: [{ key, data, ageMs: 0 }] },
  )
  if (navigation.failure) throw navigation.failure

  return renderVue(navigation, {
    setup,
    dehydrate({ stores }) {
      stores.portfolio = { model: { compared, drawer, filter, hidden } }
    },
  })
}

export const render = async (initialState: Portfolio) => {
  return (await renderPage(initialState)).html
}

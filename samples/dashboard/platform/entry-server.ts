import type { RouteRecordName } from 'vue-router'
import { renderPage as renderVue } from '@go-ssr/platform/server'
import { app } from './app'
import type { Portfolio } from '../src/core/portfolio.go'

export const renderPage = async (initialState: Portfolio, setup?: Record<string, unknown>) => {
  const navigation = await app.navigate(
    { name: initialState.page as RouteRecordName },
    { stores: { portfolio: { model: initialState } } },
  )
  if (navigation.failure) throw navigation.failure

  return renderVue(navigation, { setup })
}

export const render = async (initialState: Portfolio) => {
  return (await renderPage(initialState)).html
}

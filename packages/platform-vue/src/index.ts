import { createHead, renderDOMHead } from '@unhead/vue/client'
import { orderHead } from './head.js'
import { pagePending } from './router-view.js'
import { requestStrategyKey } from '@go-ssr/runtime/data'
import {
  createApp,
  createSSRApp,
  defineComponent,
  h,
  inject,
  onErrorCaptured,
  shallowRef,
  type App,
  type Component,
  type InjectionKey,
} from 'vue'
import { createPinia, type Pinia, type StateTree } from 'pinia'
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  START_LOCATION,
  type NavigationFailure,
  type Router,
  type RouteLocationRaw,
  type RouteRecordRaw,
  type RouterHistory,
} from 'vue-router'
import { DataLoaderPlugin } from 'vue-router/experimental'
import { createNavigationGuard, type Loader, type Middleware } from '@go-ssr/runtime/router'
import { Routine } from '@go-ssr/runtime/async'
import { loaderLocation, navigationLoaders, type LoaderState } from './navigation.js'
import { colada } from './colada.js'
import { publicError, type PublicError } from '@go-ssr/runtime/errors'
import { provideSetup } from '@go-ssr/runtime/setup'
import { planPlugins, runPlugins, servicesKey, type Plugin } from './plugins.js'

export { definePlugin, getInjections, type PluginContext, type Plugin } from './plugins.js'
export { Page, Layout, bindLayout } from './router-view.js'

// oxlint-disable-next-line typescript/consistent-type-definitions -- Extended by generated application types.
export interface PluginServices {}

declare module 'vue-router' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Merge with Vue Router's RouteMeta.
  interface RouteMeta {
    middleware?: readonly Middleware[]
    loader?: Loader
  }
}

type Stores = Record<string, StateTree>

export type RenderOptions = {
  props?: Record<string, unknown>
  setup?: Record<string, unknown> | undefined
}

export type QuerySnapshot = {
  key: readonly string[]
  data?: unknown
  ageMs: number
  error?: true
}

type NavigationLoaders = ReturnType<typeof navigationLoaders>
const pendingUpdates: InjectionKey<NavigationLoaders['updatePending']> = Symbol('pending query updates')

// Register a synchronous edit for snapshots from a read already in flight.
// The edit runs before merge and is discarded if the read is superseded.
export const usePendingQueryUpdates = (): NavigationLoaders['updatePending'] => {
  const update = inject(pendingUpdates)
  if (!update) throw new Error('Pending query updates require a browser app created with defineApp')
  return update
}

type QueryCache = {
  stage?(snapshots: readonly QuerySnapshot[], signal: AbortSignal): void
  scope?(owner: object): void
  install(app: App): void
  storeIds: readonly string[]
  snapshot(): QuerySnapshot[]
  merge(snapshots: readonly QuerySnapshot[]): void
  finishInitialNavigation(): void
}

export type QueryAdapter = (pinia: Pinia, seed?: readonly QuerySnapshot[]) => QueryCache

export type Navigation = {
  queries: QueryCache
  pinia: Pinia
  router: Router
  create: (ssr: boolean, options?: RenderOptions) => App
  failure?: NavigationFailure | void
  collectPluginState?: () => Promise<Record<string, unknown>>
}

type NavigationOptions = {
  stores?: Stores
  queries?: readonly QuerySnapshot[]
  signal?: AbortSignal | undefined
}

type MountOptions = {
  props?: Record<string, unknown>
  initialRoute?: RouteLocationRaw
}

type Application = {
  root: Component
  errorPage?: Component
  navigationErrors?: 'inline' | 'page'
  routes: readonly RouteRecordRaw[]
  middleware: Record<string, Middleware>
  navigationEndpoint?: string
  plugins?: Record<string, Plugin>
  install?: (app: App, ssr: boolean) => void
}

export const defineApp = ({
  root,
  errorPage,
  navigationErrors = 'page',
  routes,
  middleware,
  navigationEndpoint = '/__data',
  plugins = {},
  install,
}: Application) => {
  const browserPlan = planPlugins(plugins)
  const shared = Object.entries(plugins).filter(([file]) => !file.endsWith('.client.ts'))
  const serverPlan =
    shared.length === Object.keys(plugins).length ? browserPlan : planPlugins(Object.fromEntries(shared))
  const guards = new Map<string, Middleware>()
  for (const [file, guard] of Object.entries(middleware)) {
    const name = file.split('/').at(-1)!
    if (guards.has(name)) throw new Error(`Duplicate global middleware ${name}`)
    guards.set(name, guard)
  }
  const globals = [...guards.keys()].sort().map(name => guards.get(name)!)

  const createNavigation = async (
    history: RouterHistory,
    ssr: boolean,
    { stores, queries: seed, signal }: NavigationOptions,
    pluginState?: Record<string, unknown>,
  ): Promise<Navigation> => {
    const pinia = createPinia()
    if (stores) {
      // Pinia installs refs into these records. Keep them local to this navigation.
      pinia.state.value = Object.fromEntries(Object.entries(stores).map(([id, state]) => [id, { ...state }]))
    }

    const queries = colada(pinia, seed)
    const plugins = await runPlugins(ssr ? serverPlan : browserPlan, { ssr, signal, pinia, seed: pluginState })
    const router = createRouter({ routes, history, strict: true, sensitive: true })
    const loaderApp = createSSRApp({}).use(pinia)
    const app = {
      pinia,
      router,
      strategy: plugins.strategy,
      injections: plugins.services,
      runWithContext: loaderApp.runWithContext,
    }
    queries.scope?.(app)
    const guard = createNavigationGuard({
      app,
      globals,
      signal,
      // A redirect supplies its own params, independent of the previous route.
      resolve: target => router.resolve(target as RouteLocationRaw, START_LOCATION),
    })
    let loaders: NavigationLoaders | undefined
    if (ssr) {
      router.beforeEach(guard)
    } else {
      loaders = navigationLoaders(
        router,
        navigationEndpoint,
        readState<LoaderState[]>('loader-state'),
        queries.merge,
        guard,
        plugins.strategy,
        queries.stage,
      )
    }

    // Memory navigation precedes root component construction. Give the
    // loader plugin the same Pinia and injection context as the eventual app.
    queries.install(loaderApp)
    loaderApp.provide(servicesKey, plugins.services)
    loaderApp.use(DataLoaderPlugin, { router, isSSR: ssr })

    const failure = shallowRef<PublicError>()
    const showError = (error: unknown) => {
      failure.value = publicError(error)
    }
    const page = errorPage
      ? defineComponent({
          name: 'Application',
          inheritAttrs: false,
          setup(_, { attrs }) {
            onErrorCaptured(error => {
              if (failure.value) return
              showError(error)
              return false
            })
            return () => (failure.value ? h(errorPage, failure.value) : h(root, attrs))
          },
        })
      : root
    if (errorPage) {
      if (navigationErrors === 'page') router.onError(showError)
      router.afterEach((_to, _from, problem) => {
        if (!problem) failure.value = undefined
      })
    }

    const create = (ssr: boolean, { props, setup }: RenderOptions = {}) => {
      const build = ssr ? createSSRApp : createApp
      const instance = build(page, props).use(pinia)
      queries.install(instance)
      instance.use(router)
      instance.provide(servicesKey, plugins.services)
      instance.config.globalProperties.$injections = plugins.services
      if (plugins.strategy) instance.provide(requestStrategyKey, plugins.strategy)
      if (loaders) instance.provide(pendingUpdates, loaders.updatePending)
      provideSetup(instance, setup)
      install?.(instance, ssr)
      return instance
    }

    return { ...app, queries, create, collectPluginState: plugins.collectState }
  }

  const navigate = async (target: RouteLocationRaw, options: NavigationOptions = {}) => {
    const navigation = await createNavigation(createMemoryHistory(), true, options)
    navigation.router.beforeResolve(async to => {
      const loaders = to.matched.flatMap(record => (record.meta.loader ? [record.meta.loader] : []))
      if (!loaders.length) return
      const ctx = Routine.createContext({ signal: options.signal, app: navigation })
      try {
        await Promise.all(loaders.map(loader => Routine.run(ctx, loader, loaderLocation(to))))
      } finally {
        ctx.cancel()
      }
    })
    const failure = await navigation.router.push(target)
    return { ...navigation, failure }
  }

  const mount = async (options: MountOptions = {}) => {
    const error = readState<PublicError>('app-error')
    if (error && errorPage) {
      createSSRApp(errorPage, error).mount('#app')
      return
    }

    const stores = readState<Stores>('pinia-state')
    const queries = readState<QuerySnapshot[]>('colada-state')
    const { initialRoute, props } = options
    const pluginState = readState<Record<string, unknown>>('plugin-state')
    const history = initialRoute ? createMemoryHistory() : createWebHistory()
    const { router, create, queries: cache } = await createNavigation(history, false, { stores, queries }, pluginState)
    if (initialRoute) {
      const failure = await router.push(initialRoute)
      if (failure) throw failure
    }

    const hydrate = stores !== undefined || pluginState !== undefined
    const app = create(hydrate, { props, setup: readState('setup-data') })
    const title = document.querySelector('title')?.getAttribute('data-go-ssr-default') ?? document.title
    const pending = new Set<symbol>()
    const head = orderHead(
      createHead({
        init: title ? [{ title }] : [],
        hooks: {
          'dom:beforeRender'(event) {
            if (pending.size) event.shouldRender = false
          },
        },
      }),
    )
    app.use(head)
    app.provide(pagePending, (id, busy) => {
      if (busy) pending.add(id)
      else if (pending.delete(id) && !pending.size) renderDOMHead(head)
    })
    await router.isReady()
    cache.finishInitialNavigation()
    if (!initialRoute && router.currentRoute.value.redirectedFrom) {
      // A client-only decision may require different page data.
      window.location.replace(router.currentRoute.value.fullPath)
      return
    }

    app.mount('#app')
  }

  return { navigate, mount }
}

export const readState = <T>(id: string): T | undefined => {
  const element = document.getElementById(id)
  if (element) return JSON.parse(element.textContent!)
}

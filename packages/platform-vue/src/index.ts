import { createApp, createSSRApp, type App, type Component } from 'vue'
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
import { createNavigationGuard, type Middleware } from '@go-ssr/runtime/router'
import { provideSetup } from '@go-ssr/runtime/setup'

declare module 'vue-router' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Merge with Vue Router's RouteMeta.
  interface RouteMeta {
    middleware?: readonly Middleware[]
  }
}

type Stores = Record<string, StateTree>

export type RenderOptions = {
  props?: Record<string, unknown>
  setup?: Record<string, unknown> | undefined
}

export type QuerySnapshot = {
  key: readonly string[]
  data: unknown
  ageMs: number
}

type QueryCache = {
  install(app: App): void
  storeIds: readonly string[]
  snapshot(): QuerySnapshot[]
}

export type QueryAdapter = (pinia: Pinia, seed?: readonly QuerySnapshot[]) => QueryCache

export type Navigation = {
  queries?: QueryCache
  pinia: Pinia
  router: Router
  create: (ssr: boolean, options?: RenderOptions) => App
  failure?: NavigationFailure | void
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
  colada?: QueryAdapter
  routes: readonly RouteRecordRaw[]
  middleware: Record<string, Middleware>
  install?: (app: App, ssr: boolean) => void
}

export const defineApp = ({ root, routes, middleware, install, colada }: Application) => {
  const globals = Object.keys(middleware)
    .sort()
    .map(file => middleware[file])

  // Only the route definitions are shared. Each navigation owns its stores,
  // guard chain and history, including concurrent Node renders.
  const createNavigation = (
    history: RouterHistory,
    { stores, queries: seed, signal }: NavigationOptions,
  ): Navigation => {
    const pinia = createPinia()
    if (stores) {
      // Pinia installs refs into these records. Keep them local to this navigation.
      pinia.state.value = Object.fromEntries(Object.entries(stores).map(([id, state]) => [id, { ...state }]))
    }

    const queries = colada?.(pinia, seed)
    const router = createRouter({ routes, history, strict: true, sensitive: true })
    const app = { pinia, router }
    router.beforeEach(
      createNavigationGuard({
        app,
        globals,
        signal,
        // A redirect supplies its own params, independent of the previous route.
        resolve: target => router.resolve(target as RouteLocationRaw, START_LOCATION),
      }),
    )

    const create = (ssr: boolean, { props, setup }: RenderOptions = {}) => {
      const build = ssr ? createSSRApp : createApp
      const instance = build(root, props).use(pinia)
      queries?.install(instance)
      instance.use(router)
      provideSetup(instance, setup)
      install?.(instance, ssr)
      return instance
    }

    return { ...app, queries, create }
  }

  const navigate = async (target: RouteLocationRaw, options: NavigationOptions = {}) => {
    const navigation = createNavigation(createMemoryHistory(), options)
    const failure = await navigation.router.push(target)
    return { ...navigation, failure }
  }

  const mount = async (options: MountOptions = {}) => {
    const stores = readState<Stores>('pinia-state')
    const queries = readState<QuerySnapshot[]>('colada-state')
    if (queries && !colada) throw new Error('Register @go-ssr/platform-vue/colada before hydrating queries')
    const { initialRoute, props } = options
    const navigation = initialRoute
      ? await navigate(initialRoute, { stores, queries })
      : createNavigation(createWebHistory(), { stores, queries })
    if (navigation.failure) throw navigation.failure

    const { router, create } = navigation
    const app = create(stores !== undefined, { props, setup: readState('setup-data') })
    await router.isReady()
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

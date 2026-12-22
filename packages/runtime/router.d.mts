type Values = Readonly<Record<string, string | undefined>>

export interface RouteLocation {
  readonly name: string
  readonly path: string
  readonly fullPath: string
  readonly params: Values
  readonly query: Values
}

type Destination = string | { name: string, params?: Record<string, string | readonly string[] | undefined> }
type Result = void | boolean | Destination
export type Middleware = (to: RouteLocation, from: RouteLocation | undefined) => Promise<Result>

export declare function defineRouteMiddleware(body: Middleware): Middleware

interface Route {
  name?: string | symbol | null | undefined
  path: string
  fullPath: string
  params: Record<string, string | string[] | undefined>
  query: Record<string, string | null | (string | null)[] | undefined>
  matched: readonly { meta: { middleware?: readonly Middleware[] } }[]
  redirectedFrom?: object | undefined
}

export declare function createNavigationGuard(options: {
  app: { pinia: object }
  globals: readonly Middleware[]
  resolve: (target: Destination) => Pick<Route, 'fullPath' | 'matched'>
  signal?: AbortSignal | undefined
}): (to: Route, from: Route) => Promise<string | false | undefined>

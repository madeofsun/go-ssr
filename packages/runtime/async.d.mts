export interface RoutineContext {
  readonly cancelled: boolean
}

export interface RoutineController extends RoutineContext {
  cancel(): void
}

export declare const Routine: {
  createContext(options?: { signal?: AbortSignal }): RoutineController
  run<Args extends unknown[], T>(
    ctx: RoutineController,
    loader: (...args: Args) => Promise<T>,
    ...args: Args
  ): Promise<T>
  parallel<T extends Record<string, () => Promise<unknown>>>(
    tasks: T
  ): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }>
  CTX(): RoutineContext
  isCancelled(error: unknown): boolean
  isTimeout(error: unknown): boolean
}

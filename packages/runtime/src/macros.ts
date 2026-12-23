declare global {
  /** Keep this callback in the browser build and exclude it from SSR. */
  function $clientOnly<F extends (...args: any[]) => unknown>(callback: F): F
}

export {}

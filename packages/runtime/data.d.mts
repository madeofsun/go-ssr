export interface Query<Input, Output> {
  (params: Input, signal?: AbortSignal): Promise<Output>
  readonly path: string
}

export function defineQuery<Input extends { [K in keyof Input]-?: string }, Output extends object>(
  path: `/api/${string}`,
): Query<Input, Output>

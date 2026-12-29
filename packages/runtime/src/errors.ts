import { Routine } from './async.js'

export type PublicError = {
  status: number
  statusText?: string
  message: string
  cause?: unknown
}

class ApplicationError extends Error {
  readonly status: number
  readonly statusText?: string

  constructor({ status, statusText, message, cause }: PublicError) {
    super(message, { cause })
    this.status = status
    this.statusText = statusText
  }
}

const internalError = () => ({ status: 500, message: 'Internal Server Error' })

export const createError = (details: PublicError) => {
  const valid =
    Number.isInteger(details.status) &&
    details.status >= 400 &&
    details.status <= 599 &&
    typeof details.message === 'string' &&
    (details.statusText === undefined || typeof details.statusText === 'string')
  return new ApplicationError(valid ? details : internalError())
}

export const publicError = (error: unknown): PublicError => {
  if (Routine.isTimeout(error)) return { status: 504, message: 'Gateway Timeout' }
  if (!(error instanceof ApplicationError)) return internalError()

  const result: PublicError = { status: error.status, message: error.message }
  if (error.statusText !== undefined) result.statusText = error.statusText
  if (typeof window !== 'undefined') {
    if (error.cause !== undefined) result.cause = error.cause
    return result
  }

  const seen = new Set([error])
  let cause = error.cause
  while (cause instanceof ApplicationError && !seen.has(cause)) {
    result.message += ': ' + cause.message
    seen.add(cause)
    cause = cause.cause
  }
  return result
}

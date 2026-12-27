import { Routine } from './async.js'

export type PublicError = {
  statusCode: number
  statusMessage: string
}

class ApplicationError extends Error {
  readonly statusCode: number
  readonly statusMessage: string

  constructor({ statusCode, statusMessage }: PublicError) {
    super(statusMessage)
    this.statusCode = statusCode
    this.statusMessage = statusMessage
  }
}

const internalError = () => ({ statusCode: 500, statusMessage: 'Internal Server Error' })

export const createError = (details: PublicError) => {
  const valid =
    Number.isInteger(details.statusCode) &&
    details.statusCode >= 400 &&
    details.statusCode <= 599 &&
    typeof details.statusMessage === 'string'
  return new ApplicationError(valid ? details : internalError())
}

export const publicError = (error: unknown): PublicError => {
  if (Routine.isTimeout(error)) return { statusCode: 504, statusMessage: 'Gateway Timeout' }
  if (!(error instanceof ApplicationError)) return internalError()
  return { statusCode: error.statusCode, statusMessage: error.statusMessage }
}

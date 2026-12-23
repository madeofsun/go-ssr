import { stripVTControlCharacters } from 'node:util'

type Position = {
  line: number
  column: number
  offset?: number
}

type Span = {
  start: Position
  end?: Position
}

type Location = Position | Span
type LocatedNode = { loc?: Location | null }

type LocatedError = Error &
  LocatedNode & {
    sourceLoc?: Location
    hint?: string
  }

// Keep the most specific AST span as an error crosses nested expressions,
// callbacks and declarations. The outer boundary supplies the original file.
export const located = (cause: unknown, node?: LocatedNode | null) => {
  if (!(cause instanceof Error)) throw cause
  const error = cause as LocatedError
  error.sourceLoc ??= node?.loc ?? undefined
  return error
}

export const failure = (node, message: string, hint?: string) => {
  const error = located(new Error(message), node)
  error.hint = hint
  return error
}

const position = (pos: Position) => {
  // Babel columns are zero-based. Vue locations have an offset and a
  // one-based column. Publish one-based coordinates for both.
  return { line: pos.line, column: pos.column + (pos.offset === undefined ? 1 : 0) }
}

const plain = (text: string) => {
  // oxlint-disable-next-line no-control-regex -- Strip remaining ASCII controls from terminal output.
  const controls = /[\x00-\x1f\x7f]/g
  return stripVTControlCharacters(text).replaceAll('\t', '  ').replace(controls, ' ')
}

const render = (
  diagnostic: Pick<CompilerDiagnostic, 'filename' | 'start' | 'end' | 'sourceLine' | 'reason' | 'hint'>,
  color: boolean,
) => {
  const { filename, start, end, reason, hint, sourceLine } = diagnostic
  const paint = (code: string, text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text)
  const label = String(start.line)
  const before = plain(sourceLine.slice(0, start.column - 1))
  const stop = end.line === start.line ? end.column - 1 : sourceLine.length
  const marked = plain(sourceLine.slice(start.column - 1, stop))
  const after = plain(sourceLine.slice(stop))
  const gutter = ' '.repeat(label.length)
  const carets = '^'.repeat(Math.max(1, [...marked].length))
  const lines = [
    `${plain(filename)}:${start.line}:${start.column}: ${plain(reason)}`,
    `${label} | ${before}${paint('1;31', marked)}${after}`,
    `${gutter} | ${' '.repeat([...before].length)}${paint('1;31', carets)}`,
  ]
  if (hint) lines.push(paint('1;36', 'help') + '  ' + plain(hint))
  return lines.join('\n')
}

export class CompilerDiagnostic extends Error {
  declare filename: string
  declare start: ReturnType<typeof position>
  declare end: ReturnType<typeof position>
  declare reason: string
  declare sourceLine: string
  declare hint?: string

  constructor(filename: string, source: string, error: LocatedError, node?: LocatedNode) {
    const loc = error.sourceLoc ?? error.loc ?? node?.loc
    const start = position(loc && 'start' in loc ? loc.start : (loc ?? { line: 1, column: 0 }))
    const end = loc && 'end' in loc && loc.end ? position(loc.end) : { ...start, column: start.column + 1 }
    const sourceLine = source.split(/\r\n?|\n/)[start.line - 1] ?? ''
    const details = { filename, start, end, sourceLine, reason: error.message, hint: error.hint }
    super(render(details, false), { cause: error })
    this.name = 'CompilerDiagnostic'
    Object.assign(this, details)
  }
}

// Vite and programmatic consumers get stable plain messages. Add color only
// at the terminal that will actually receive a diagnostic.
export const formatDiagnostic = (error: CompilerDiagnostic, stream: { isTTY?: boolean } = process.stderr) => {
  const color = !!stream.isTTY && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb'
  const label = color ? '\x1b[1;31merror\x1b[0m' : 'error'
  return label + '  ' + render(error, color)
}

// Only the command-line generators own the exit status. Leave unexpected
// failures alone so a compiler bug still produces its original stack trace.
export const runGenerator = (generate: () => void) => {
  try {
    generate()
  } catch (error) {
    if (!(error instanceof CompilerDiagnostic)) throw error
    process.stderr.write(formatDiagnostic(error) + '\n')
    process.exitCode = 1
  }
}

export const diagnose = <T>(filename: string, source: string, action: () => T, node?): T => {
  try {
    return action()
  } catch (error) {
    if (!(error instanceof Error) || error instanceof CompilerDiagnostic) throw error
    throw new CompilerDiagnostic(filename, source, error, node)
  }
}

import { failure } from './diagnostics.js'
import { field } from './types.js'

type NameNode = {
  loc?: {
    start: {
      line: number
      column: number
    }
  } | null
}

type Declaration = {
  name: string
  node?: NameNode
}

const location = (node?: NameNode) => {
  const pos = node?.loc?.start
  return pos ? ` at ${pos.line}:${pos.column + 1}` : ''
}

// Distinct JS names can become the same Go field after capitalization.
export const fieldScope = () => {
  const names = new Map<string, Declaration>()
  return (name: string, node?: NameNode) => {
    const symbol = field(name)
    const previous = names.get(symbol)
    if (previous) {
      throw failure(
        node,
        `Conflicting Go name ${symbol} for ${name}. Already declared by ${previous.name}${location(previous.node)}.`,
        'Choose names that stay distinct when capitalized in Go.',
      )
    }

    names.set(symbol, { name, node })
    return symbol
  }
}

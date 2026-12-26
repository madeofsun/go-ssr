import { posix as path } from 'node:path'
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

type ExportOwner = {
  file: string
  node: NameNode
}

export type ModuleSymbols = ReturnType<typeof moduleSymbols>

// References need unique identities while all files share a type table.
// The Go linker restores the public spellings after resolving each owner.
export const moduleSymbols = (split: boolean) => {
  const exported = new Map<string, ExportOwner>()
  const used = new Set<string>()
  const names: Record<string, string> = Object.create(null)

  const declare = (file: string, name: string, node: NameNode, external: boolean) => {
    if (external) {
      const key = (split ? path.dirname(file) : '') + '/' + name
      const previous = exported.get(key)
      if (previous) {
        throw failure(
          node,
          `Conflicting Go export ${name}. Already declared in ${previous.file}${location(previous.node)}.`,
        )
      }
      exported.set(key, { file, node })
    }

    // User identifiers cannot contain underscores.
    const internal = used.has(name) ? name + '__' + used.size : name
    used.add(internal)
    if (external && internal !== name) names[internal] = name
    return internal
  }

  return { declare, names }
}

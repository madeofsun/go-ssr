import type { ModuleSymbols } from './symbols.js'
import { compileModule } from './modules.js'
import { createCompiler, validateSourcePath } from './output.js'
import { checkSharedOperation } from './safety.js'
import { sourceFile } from './spread.js'

export { CompilerDiagnostic, formatDiagnostic, runGenerator } from './diagnostics.js'

export type CompileOptions = {
  packageName: string
  runtimeModule?: string
  modules: Record<string, string>
}

// A standalone module has no browser-only regions or permitted reactive writes.
const checkStatement = (node: unknown) => {
  if (Array.isArray(node)) {
    for (const item of node) checkStatement(item)
  } else if (node && typeof node === 'object' && 'type' in node) {
    checkSharedOperation(node, node)
    for (const child of Object.values(node)) checkStatement(child)
  }
}

const lower = ({ modules }: Omit<CompileOptions, 'packageName'>, symbols: ModuleSymbols) => {
  const files = new Map<string, ReturnType<typeof sourceFile>>()
  const records = new Map()
  const imports = new Set<string>()
  const functions = new Set<string>()

  for (const [filename, source] of Object.entries(modules)) {
    if (!filename.endsWith('.go.ts')) throw new Error(`Expected a shared *.go.ts module: ${filename}`)
    const unit = sourceFile(records)
    compileModule(filename, source, { ...unit, imports, functions, symbols, exportHelpers: true }, checkStatement)
    files.set(filename, unit)
  }

  return { files, imports }
}

const outputName = (filename: string) => {
  validateSourcePath(filename, ['ts'])
  return filename.slice(4, -'.go.ts'.length) + '.ts.go'
}

export const { compile, compileFiles, writeGenerated } = createCompiler<CompileOptions>(
  '@go-ssr/compiler',
  outputName,
  lower,
)

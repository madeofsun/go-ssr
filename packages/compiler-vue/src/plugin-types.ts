import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compilerOptions, isNativeRecord, nativeValue, nativeSignature } from '@go-ssr/compiler/core'
import ts from 'typescript'
import type { ServiceType } from './plugins.js'

type Services = Map<string, ServiceType>

const projectOptions = (root: string): ts.CompilerOptions => {
  const filename = resolve(root, 'tsconfig.json')
  if (!ts.sys.fileExists(filename)) return compilerOptions

  const { config, error } = ts.readConfigFile(filename, ts.sys.readFile)
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))

  // Follow extends and path aliases, but only load plugin entry points and
  // their imports. The application's generated files may not exist yet.
  const host = { ...ts.sys, readDirectory: () => [] }
  const { options } = ts.parseJsonConfigFileContent(config, host, root, undefined, filename)
  return { ...compilerOptions, ...options }
}

const needsInference = (services: Services): boolean => {
  for (const service of services.values()) {
    if (!service) return true
    if (typeof service === 'object' && 'fields' in service) return true
  }
  return false
}

// A first build can refer to generated files before templates have been written.
const pluginProgram = (files: string[], sources: Map<string, string>, options: ts.CompilerOptions) => {
  const host = ts.createCompilerHost(options)
  const { readFile, fileExists, directoryExists } = host
  const directories = new Set<string>()
  for (const file of sources.keys()) {
    let dir = dirname(file)
    while (dir !== dirname(dir) && !directories.has(dir)) {
      directories.add(dir)
      dir = dirname(dir)
    }
  }
  host.readFile = file => sources.get(resolve(file)) ?? readFile(file)
  host.fileExists = file => sources.has(resolve(file)) || fileExists(file)
  host.directoryExists = dir => directories.has(resolve(dir)) || !!directoryExists?.(dir)
  return ts.createProgram(files, options, host)
}

const property = (checker: ts.TypeChecker, type: ts.Type, key: string) => {
  const symbol = type.getProperty(key)
  if (symbol) return checker.getTypeOfSymbol(symbol)
}

const providedType = (checker: ts.TypeChecker, file: ts.SourceFile) => {
  const entry = file.statements.find(ts.isExportAssignment)?.expression
  if (!entry) return
  const plugin = ts.isCallExpression(entry) ? entry.arguments[0] : entry
  if (!plugin) return
  const setup = property(checker, checker.getTypeAtLocation(plugin), 'setup')
  const result = setup?.getCallSignatures()[0]?.getReturnType()
  const resolved = result && checker.getAwaitedType(result)
  if (resolved) return property(checker, resolved, 'provide')
}

const inferServices = (
  checker: ts.TypeChecker,
  provided: ts.Type,
  services: Services,
  declare: (type: ts.Type) => number,
) => {
  for (const [key, service] of services) {
    const type = property(checker, provided, key)
    if (!type) continue
    if (service && typeof service === 'object' && 'fields' in service) {
      // An object literal may initialize a named tree. Its visible fields
      // alone would lose the type of omitted children and the root itself.
      if (type.aliasSymbol || type.symbol?.flags & ts.SymbolFlags.Interface) {
        try {
          const contract = nativeValue(checker, type, declare)
          if (isNativeRecord(contract.value)) {
            services.set(key, contract)
            continue
          }
        } catch (error) {
          // A service group can contain methods and browser-only fields.
          if (!(error instanceof Error)) throw error
        }
      }
      inferServices(checker, type, service.fields, declare)
      continue
    }
    if (service) continue

    try {
      if (checker.isArrayType(type) || (type.flags & ts.TypeFlags.Object && !type.getCallSignatures().length)) {
        services.set(key, nativeValue(checker, type, declare))
        continue
      }
      const [signature] = type.getCallSignatures()
      if (!signature || signature.getReturnType().flags & ts.TypeFlags.Any) continue
      services.set(key, nativeSignature(checker, type, declare))
    } catch (error) {
      // A paired plugin may expose services used only by the browser.
      // Report incompatible types where shared code consumes them.
      if (!(error instanceof Error)) throw error
      services.set(key, { unsupported: error.message })
    }
  }
}

export const inferPluginServices = (
  files: ReadonlyMap<string, Services>,
  sources: ReadonlyMap<string, string>,
  root?: URL,
  templates?: ReadonlyMap<string, string>,
) => {
  const pending = [...files].filter(([, services]) => needsInference(services))
  if (!pending.length) return

  const base = root ? fileURLToPath(root) : process.cwd()
  const inputs = new Map<string, string>()
  for (const [file, text] of templates ?? []) inputs.set(resolve(base, file), text)
  for (const [file, text] of sources) inputs.set(resolve(base, file), text)

  const program = pluginProgram(
    pending.map(([file]) => resolve(base, file)),
    inputs,
    root ? projectOptions(base) : compilerOptions,
  )
  const checker = program.getTypeChecker()
  // Keep the names local to this TypeScript program. Unrelated declarations
  // can have the same source name, while imports can alias the same type.
  const records = new Map<ts.Type, number>()
  const declare = (type: ts.Type) => {
    const known = records.get(type)
    if (known !== undefined) return known
    const id = records.size
    records.set(type, id)
    return id
  }
  for (const [file, services] of pending) {
    const source = program.getSourceFile(resolve(base, file))!
    const provided = providedType(checker, source)
    if (provided) inferServices(checker, provided, services, declare)
  }
}

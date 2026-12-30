import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { diagnose, failure } from './diagnostics.js'
import { fieldScope } from './symbols.js'
import { check } from './functions.js'
import { goImports, goPackages } from './go-imports.js'
import { type TypedValue, field, goType, isNativeRecord, nativeRecordType, union } from './types.js'

export type ComponentIntegration = {
  attributes?: readonly string[] | true
  listeners?: readonly string[] | true
}

export type CompilerIntegration = {
  source: string
  goImport: string
  types?: string | URL
  include?: readonly string[]
  exclude?: readonly string[]
  overrides?: Readonly<Record<string, string>>
  components?: Readonly<Record<string, ComponentIntegration>>
}

export type IntegrationOptions = {
  integrations?: readonly CompilerIntegration[]
  root?: string | URL
  runtimeModule?: string
}

type DataType = {
  type: string
  literals?: readonly (string | number | boolean)[]
}

type SignatureRecords = Map<string, Record<string, string>>
type DeclareRecord = (type: ts.Type) => number

type RecordResolution = {
  records: SignatureRecords
  resolved: Map<ts.Type, string>
  declare: DeclareRecord
}

const resolveRecords = (declare: DeclareRecord): RecordResolution => ({
  records: new Map(),
  resolved: new Map(),
  declare,
})

export type NativeValue = {
  value: string
  records: SignatureRecords
}

export type NativeSignature = {
  async?: boolean
  records?: SignatureRecords
  minArgs?: number
  params: string[]
  result: string
}

type IntegratedFunction = NativeSignature & {
  type: 'function'
  code: string
}

export const goSignature = ({ params, result, async }: NativeSignature) => {
  const inputs = params.map(goType)
  if (async) return `func(${['context.Context', ...inputs].join(', ')}) (${goType(result)}, error)`
  return `func(${inputs.join(', ')}) ${goType(result)}`
}

export type IntegratedComponent = {
  type: 'component'
  code: string
  propsType: string
  props: ReadonlyMap<string, DataType>
  slots: ReadonlyMap<string, boolean>
  attributes?: ComponentIntegration['attributes']
  listeners?: ComponentIntegration['listeners']
}

type IntegrationExport = TypedValue | IntegratedFunction | IntegratedComponent

type LocatedImport = {
  filename: string
  source: string
  node: Parameters<typeof failure>[0]
}

type SignatureCheck = {
  name: string
  code: string
  location: LocatedImport
}

export const compilerOptions: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ES2022,
  allowJs: true,
  strict: true,
  skipLibCheck: true,
  types: [],
}

const goName = (name: string) => {
  if (name === 'id') return 'ID'
  return name[0]?.toUpperCase() + name.slice(1)
}

const recordType = (type: ts.Type, checker: ts.TypeChecker, resolution: RecordResolution, stack: Set<ts.Type>) => {
  const { records, resolved } = resolution
  const known = resolved.get(type)
  if (known) return known

  // Reserve the name before resolving a slice with this element type.
  if (stack.has(type)) {
    const reference = nativeRecordType(resolution.declare(type))
    resolved.set(type, reference)
    records.set(reference, Object.create(null))
    return reference
  }

  const name = checker.typeToString(type)
  check(stack.size < 32, 'Native record nesting is too deep: ' + name)
  const fields = type.getProperties()
  check(
    fields.length &&
      !type.getCallSignatures().length &&
      !type.getConstructSignatures().length &&
      !checker.getIndexInfosOfType(type).length &&
      !type.isClass(),
    'Expected a data record, got ' + name,
  )
  const declare = fieldScope()
  const shape: Record<string, string> = Object.create(null)
  const nested = new Set(stack).add(type)
  const members = fields.map(property => {
    const key = property.getName()
    const value = dataType(checker.getTypeOfSymbol(property), checker, resolution, nested)
    check(!value.literals, 'Unsupported literal field ' + key + ' in ' + name)
    shape[key] = value.type
    const tag = key + (value.type.endsWith('|undefined') ? ',omitempty' : '')
    return declare(key) + ' ' + goType(value.type) + ' `json:"' + tag + '"`'
  })
  // Propagate names up recursive paths. A different signature can enter
  // the graph at any node, including a branch that shares a back reference.
  const recursive = Object.values(shape).some(value => isNativeRecord(value.replace(/^\[\]/, '*')))
  const result = recursive
    ? (resolved.get(type) ?? nativeRecordType(resolution.declare(type)))
    : '*struct{' + members.join('; ') + '}'
  resolved.set(type, result)
  records.set(result, shape)
  return result
}

const dataType = (
  type: ts.Type,
  checker: ts.TypeChecker,
  resolution?: RecordResolution,
  stack = new Set<ts.Type>(),
): DataType => {
  const members = type.isUnion() ? type.types : [type]
  const types: string[] = []
  const literals: (string | number | boolean)[] = []
  let wide = false

  for (const member of members) {
    if (member.flags & ts.TypeFlags.Undefined) {
      types.push('undefined')
    } else if (resolution && member.flags & ts.TypeFlags.Null) {
      types.push('null')
    } else if (member.flags & ts.TypeFlags.StringLike) {
      types.push('string')
      if (member.isStringLiteral()) literals.push(member.value)
      else wide = true
    } else if (member.flags & ts.TypeFlags.NumberLike) {
      types.push('float64')
      if (member.isNumberLiteral()) literals.push(member.value)
      else wide = true
    } else if (member.flags & ts.TypeFlags.BooleanLike) {
      types.push('bool')
      if (member.flags & ts.TypeFlags.BooleanLiteral) literals.push(checker.typeToString(member) === 'true')
      else wide = true
    } else if (checker.isArrayType(member)) {
      const [element] = checker.getTypeArguments(member as ts.TypeReference)
      const recordElement =
        stack.has(element) && !!(element.flags & ts.TypeFlags.Object) && !checker.isArrayType(element)
      check(!stack.has(member) || recordElement, 'Recursive array in native signature: ' + checker.typeToString(member))
      const item = dataType(element, checker, resolution, new Set(stack).add(member))
      if (resolution?.records.has(item.type)) {
        // A single record is a pointer, but slices store immutable values.
        types.push('[]' + item.type.slice(1))
      } else {
        check(['string', 'bool', 'float64'].includes(item.type) && !item.literals, 'Expected a scalar or record array')
        types.push('[]' + item.type)
      }
    } else if (resolution && member.flags & ts.TypeFlags.Object) {
      types.push(recordType(member, checker, resolution, stack))
    } else {
      throw new Error(`Unsupported integration type ${checker.typeToString(type)}`)
    }
  }

  return {
    type: union(types),
    literals: !wide && literals.length && !(literals.includes(true) && literals.includes(false)) ? literals : undefined,
  }
}

const readComponent = (
  checker: ts.TypeChecker,
  type: ts.Type,
  code: string,
  config: ComponentIntegration,
): IntegratedComponent => {
  const constructors = type.getConstructSignatures()
  const [signature, extra] = constructors.length ? constructors : type.getCallSignatures()
  check(signature && !extra && !signature.typeParameters?.length, 'Expected one non-generic component signature')

  let propsType: ts.Symbol | undefined
  let slotsType: ts.Symbol | undefined
  if (constructors.length) {
    const instance = signature.getReturnType()
    propsType = instance.getProperty('$props')
    slotsType = instance.getProperty('$slots')
    check(propsType, 'Expected component $props in the TypeScript declaration')
  } else {
    const [props, context] = signature.parameters
    propsType = props
    if (context) slotsType = checker.getTypeOfSymbol(context).getProperty('slots')
  }

  const props = new Map<string, DataType>()
  const slots = new Map<string, boolean>()
  const fields = new Set<string>()

  for (const prop of propsType ? checker.getTypeOfSymbol(propsType).getProperties() : []) {
    const key = prop.getName()
    if (['class', 'style', 'key', 'ref', 'ref_for', 'ref_key'].includes(key) || /^on[^a-z]/.test(key)) continue
    const name = field(key)
    check(!fields.has(name), `Component props collide on Go field ${name}`)
    fields.add(name)
    props.set(key, dataType(checker.getTypeOfSymbol(prop), checker))
  }

  if (slotsType) {
    for (const slot of checker.getTypeOfSymbol(slotsType).getProperties()) {
      const [render] = checker.getNonNullableType(checker.getTypeOfSymbol(slot)).getCallSignatures()
      check(render, `Expected a slot callback for ${slot.getName()}`)
      check(!render.parameters.length, `Integration slot ${slot.getName()} must be unscoped`)
      slots.set(slot.getName(), !(slot.flags & ts.SymbolFlags.Optional))
    }
  }

  return {
    type: 'component',
    code,
    propsType: props.size ? code + 'Props' : 'struct{}',
    props,
    slots,
    attributes: config.attributes,
    listeners: config.listeners,
  }
}

export const nativeValue = (checker: ts.TypeChecker, type: ts.Type, declare: DeclareRecord): NativeValue => {
  const resolution = resolveRecords(declare)
  const { type: value } = dataType(type, checker, resolution)
  return { value, records: resolution.records }
}

export const nativeSignature = (
  checker: ts.TypeChecker,
  type: ts.Type,
  declare?: DeclareRecord,
): NativeSignature | undefined => {
  const resolution = declare && resolveRecords(declare)
  const [signature, extra] = type.getCallSignatures()
  if (!signature) return

  check(!extra && !signature.typeParameters?.length, 'Expected one non-generic integration function signature')
  let minArgs = 0
  const params = signature.parameters.map((param, index) => {
    const decl = param.valueDeclaration
    check(decl && ts.isParameter(decl) && !decl.dotDotDotToken, 'Expected fixed integration function parameters')
    // Package exports keep their fixed Go signatures. Paired plugins use
    // nil to distinguish an omitted argument from a supplied zero value.
    const optional = resolution && (decl.questionToken || decl.initializer)
    const supplied =
      decl.questionToken && decl.type ? checker.getTypeFromTypeNode(decl.type) : checker.getTypeOfSymbol(param)
    const { type, literals } = dataType(supplied, checker, resolution)
    check(!literals, 'Integration function parameters must use scalar or scalar array types')
    if (optional) return union([type, 'undefined'])
    minArgs = index + 1
    return type
  })
  const output = signature.getReturnType()
  const awaited = resolution && checker.getAwaitedType(output)
  const result = dataType(awaited ?? output, checker, resolution).type
  const native: NativeSignature = { params, result }
  if (awaited && awaited !== output) native.async = true
  if (resolution?.records.size) native.records = resolution.records
  if (minArgs !== params.length) native.minArgs = minArgs
  return native
}

const readValue = (checker: ts.TypeChecker, type: ts.Type, code: string): IntegrationExport => {
  const signature = nativeSignature(checker, type)
  if (signature) return { type: 'function', ...signature, code }
  return { type: dataType(type, checker).type, code }
}

const readExports = (declaration: string, entry: CompilerIntegration) => {
  const program = ts.createProgram([declaration], compilerOptions)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(declaration)
  const [diagnostic] = file ? program.getSyntacticDiagnostics(file) : []
  if (diagnostic) throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '))
  const module = file && checker.getSymbolAtLocation(file)
  check(module, `Expected TypeScript exports in ${declaration}`)
  const allowed = (name: string) => (!entry.include || entry.include.includes(name)) && !entry.exclude?.includes(name)

  const exports = new Map(
    checker
      .getExportsOfModule(module)
      .map(
        value =>
          [value.getName(), value.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(value) : value] as const,
      )
      .filter(([name, value]) => allowed(name) && value.flags & ts.SymbolFlags.Value),
  )

  for (const name of new Set([
    ...(entry.include ?? []),
    ...Object.keys(entry.components ?? {}),
    ...Object.keys(entry.overrides ?? {}),
  ])) {
    check(exports.has(name), `No included TypeScript value export ${name} in ${entry.source}`)
  }

  const names = new Map<string, string>()
  for (const name of exports.keys()) {
    const native = Object.hasOwn(entry.overrides ?? {}, name) ? entry.overrides![name] : goName(name)
    check(/^[A-Z][a-zA-Z0-9_]*$/.test(native), `Invalid Go name ${native} for ${entry.source} export ${name}`)
    check(
      !names.has(native),
      `Exports ${names.get(native)} and ${name} from ${entry.source} both map to Go name ${native}`,
    )
    names.set(native, name)
  }

  return { exports, checker }
}

const assertion = (value: IntegrationExport) => {
  if ('props' in value) {
    const signature = `func(*ssr.Buffer, ${value.propsType}, ssr.Attrs, ssr.Slots)`
    const props = [...value.props].map(([name, prop]) => `${field(name)}: *new(${goType(prop.type)})`)
    const fields = props.length ? `; var _ = ${value.propsType}{${props.join(', ')}}` : ''
    return `var _ ${signature} = ${value.code}${fields}`
  }
  if ('params' in value) {
    return `var _ ${goSignature(value)} = ${value.code}`
  }
  return `var _ ${goType(value.type)} = ${value.code}`
}

export const integrationRegistry = (
  { integrations = [], root = process.cwd(), runtimeModule }: IntegrationOptions,
  reserved: readonly string[],
) => {
  const entries = new Map<string, CompilerIntegration>()
  const packages = [...new Set(integrations.map(entry => entry.goImport))].sort()
  const packageAliases = Object.fromEntries(packages.map((path, index) => [path, `_integration${index + 1}`]))
  const declarations = new Map<string, ReturnType<typeof readExports>>()
  const checks = new Map<string, SignatureCheck>()
  const cwd = root instanceof URL ? fileURLToPath(root) : root

  for (const entry of integrations) {
    const { source, goImport, include, exclude } = entry
    check(/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/.test(source), `Invalid JS integration entry ${source}`)
    check(
      /^[\w.~-]+(?:\/[\w.~-]+)*$/.test(goImport) && !goImport.split('/').some(s => s === '.' || s === '..'),
      `Invalid Go integration import ${goImport}`,
    )
    check(!reserved.includes(source), `Cannot register an integration for built-in JS entry ${source}`)
    check(!entries.has(source), `Duplicate compiler integration for ${source}`)
    check(!(include && exclude), `Use either include or exclude for ${source}`)
    entries.set(source, entry)
  }

  const load = (entry: CompilerIntegration, filename: string) => {
    let declaration = entry.types instanceof URL ? fileURLToPath(entry.types) : entry.types
    if (declaration) {
      check(/\.d\.[cm]?ts$/.test(declaration), `Expected a .d.ts integration declaration for ${entry.source}`)
      declaration = resolve(cwd, declaration)
    } else {
      const importer = resolve(cwd, filename.replace(/\.vue$/, '.ts'))
      declaration = ts.resolveModuleName(entry.source, importer, compilerOptions, ts.sys).resolvedModule
        ?.resolvedFileName
    }
    check(declaration, `Cannot resolve TypeScript exports for ${entry.source}`)
    let result = declarations.get(entry.source + '\0' + declaration)
    if (!result) {
      result = readExports(declaration, entry)
      declarations.set(entry.source + '\0' + declaration, result)
    }
    return result
  }

  const bind = (source: string, name: string, location: LocatedImport) => {
    const entry = entries.get(source)!
    const { node, filename } = location
    if ((entry.include && !entry.include.includes(name)) || entry.exclude?.includes(name)) {
      throw failure(node, `Export ${name} from ${source} is excluded from SSR`)
    }

    const { exports, checker } = load(entry, filename)
    const value = exports.get(name)
    check(value, `No TypeScript value export ${name} in ${source}`, node)
    const native = Object.hasOwn(entry.overrides ?? {}, name) ? entry.overrides![name] : goName(name)
    const code = packageAliases[entry.goImport] + '.' + native
    const kind = Object.hasOwn(entry.components ?? {}, name) ? entry.components![name] : undefined
    const type = checker.getTypeOfSymbol(value)
    const binding = kind ? readComponent(checker, type, code, kind) : readValue(checker, type, code)
    const signature = assertion(binding)
    const key = source + '\0' + name + '\0' + signature
    checks.set(key, checks.get(key) ?? { name: `${source} export ${name}`, code: signature, location })
    return binding
  }

  const verify = () => {
    if (!checks.size) return

    const resolveImport = goImports(runtimeModule)
    const signatures = [...checks.values()]
    const used = Object.entries(packageAliases).filter(([, alias]) =>
      signatures.some(signature => signature.code.includes(alias + '.')),
    )
    const imports = new Map(used)
    const runtime = resolveImport(goPackages.ssr)
    if (signatures.some(signature => signature.code.includes('*ssr.Buffer')) && !imports.has(runtime)) {
      imports.set(runtime, 'ssr')
    }
    const ssr = imports.get(runtime)
    const assertions = signatures.map(({ code }) => (ssr ? code.replaceAll('ssr.', ssr + '.') : code))

    const dir = mkdtempSync(join(tmpdir(), 'go-ssr-integration-'))
    try {
      const file = join(dir, 'contracts.go')
      const paths = Array.from(imports, ([pkg, alias]) => `${alias} ${JSON.stringify(pkg)}`)
      const prefix = ['package integration', 'import (', ...paths, ')']
      writeFileSync(file, [...prefix, ...assertions, ''].join('\n'))
      const result = spawnSync('go', ['build', '-o', join(dir, 'contracts.a'), file], { cwd, encoding: 'utf8' })
      if (result.error) throw result.error
      if (result.status === 0) return

      const message = result.stderr.trim()
      const line = /contracts\.go:(\d+):\d+: ([^\r\n]+)/.exec(message)
      const signature = line && signatures[Number(line[1]) - prefix.length - 1]
      if (signature && line) {
        const { filename, source, node } = signature.location
        diagnose(filename, source, () => {
          throw failure(node, `Incompatible Go implementation for ${signature.name}. ${line[2]}`)
        })
      }

      throw new Error(
        `Cannot check Go integrations ${signatures.map(signature => signature.name).join(', ')}\n${message}`,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  return { has: (source: string) => entries.has(source), bind, verify, packageAliases }
}

export type IntegrationRegistry = ReturnType<typeof integrationRegistry>

export const importIntegration = (
  node,
  env,
  original: string,
  component?: (name: string, value: IntegratedComponent) => void,
) => {
  const source = node.source.value
  const registry: IntegrationRegistry | undefined = env.registry
  if (!registry?.has(source)) return false
  check(node.specifiers.length && node.importKind !== 'type', 'Expected named integration value imports', node)

  for (const spec of node.specifiers) {
    check(
      spec.type === 'ImportSpecifier' && spec.importKind !== 'type',
      'Expected a named integration value import',
      spec,
    )
    const value = registry.bind(source, spec.imported.name ?? spec.imported.value, {
      filename: env.filename,
      source: original,
      node: spec,
    })
    const name = spec.local.name
    if ('props' in value) {
      check(component, `Use integration component ${name} in a Vue template`, spec)
      component(name, value)
    } else {
      env.scope.set(name, value)
      env.members?.set(name, value)
    }
  }
  return true
}

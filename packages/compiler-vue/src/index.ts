import {
  allows,
  baseType,
  branch,
  condition,
  createCompiler,
  diagnose,
  display,
  expect,
  expression,
  field,
  fieldScope,
  integrationRegistry,
  type IntegratedComponent,
  goType,
  isArray,
  isLiteral,
  isOptional,
  optionalScalar,
  recordFields,
  validateSourcePath,
  type ModuleSymbols,
} from '@go-ssr/compiler/core'
import { isBooleanAttr, isSVGTag, camelize, capitalize, hyphenate } from '@vue/shared'
import { attributes, attrName, isHiddenFlag, properties } from './attributes.js'
import { forms } from './forms.js'
import type { ServiceType } from './plugins.js'
import { prepareScripts, registerServiceRecords } from './setup.js'
import { linkProps, pagePart, paramType, routerPackage, viewCases, type ComponentSource, type Pages } from './router.js'
import { slotBindings, slotContract } from './slots.js'
import { ssrBody } from './template.js'
import { nativeModules } from './boundaries.js'
import type { IntegrationOptions } from '@go-ssr/compiler'

export { fileRoutes, type RouteImportMode } from './router.js'
export {
  CompilerDiagnostic,
  formatDiagnostic,
  runGenerator,
  type CompilerIntegration,
  type ComponentIntegration,
  type IntegrationOptions,
} from '@go-ssr/compiler'
export { vueGoBoundaries } from './vite.js'
export { vueGoDev } from './dev.js'

export type CompileOptions = IntegrationOptions & {
  development?: boolean
  packageName: string
  components?: Record<string, ComponentSource>
  readComponent?: (filename: string) => string
  services?: ReadonlyMap<string, ServiceType>
  modules?: Record<string, string>
  records?: Record<string, Record<string, string>>
  pages?: Pages
}

type IntegratedReference = {
  name: string
  contract: IntegratedComponent
}

type SpreadBinding = {
  binding: {
    code: string
    used?: boolean
  }
  rhs: string
}

const quote = JSON.stringify
const identifier = (node, name) => node?.type === 'Identifier' && node.name === name
const calls = (node, name) => node?.type === 'CallExpression' && identifier(node.callee, name)

// Vue casts absent Boolean props to false. An explicitly bound undefined
// stays undefined. Nested record fields never undergo prop casting.
const booleanDefault = type => allows(type, 'undefined') && baseType(type) === 'bool'

const forwardedScalar = (type: string) => ['string', 'bool', 'float64'].includes(baseType(type))

const forwardedAttribute = (key: string, type: string, code: string, target: string) => {
  const prop = camelize(key)
  if (!forwardedScalar(type) || ['class', 'style'].includes(prop)) {
    throw new Error(`Unsupported forwarded prop ${prop}. Declare it on ${target} and bind it explicitly`)
  }
  const name = attrName(key)
  const boolean = isBooleanAttr(name) || isHiddenFlag(name, type)
  if (!isOptional(type)) code = `ssr.Some[${type}](${code})`
  return `ssr.ForwardProp(${quote(prop)}, ${quote(key)}, ${quote(name)}, ${code}, ${boolean})`
}

const renderParameters = (name, setup) => {
  if (!setup) return { input: ', ctx ' + name + 'Bindings', pass: ', ctx' }
  if (setup.props) return { input: ', props ' + setup.props, pass: ', props' }
  return { input: '', pass: '' }
}

const component = (name, spec, components, models, imports, resolve, development: boolean, services) => {
  const lines: string[] = []
  const contract = slotContract(name, models)
  const { setup } = spec
  const { body, scopeID, location, assets } = ssrBody(spec, development)
  let current

  if (!setup) {
    const declare = fieldScope()
    lines.push(`type ${name}Bindings struct {`)
    for (const [key, type] of Object.entries<string>(spec.bindings)) {
      if (
        !models.has(type) &&
        !['string', 'int', 'bool', 'float64', '[]string', '[]bool', '[]float64'].includes(type) &&
        !(type.startsWith('[]') && models.has('*' + type.slice(2)))
      ) {
        throw new Error(`Unknown binding type ${type}`)
      }

      lines.push(`${declare(key)} ${type}`)
    }

    lines.push('}')
  }

  const { input, pass } = renderParameters(name, setup)

  // Only explicitly selected entry points need to cross the Go package boundary.
  const entry = spec.exported ? 'Render' : 'render'
  lines.push(`func ${entry}${name}(out *ssr.Buffer${input}) {`)

  const boolProps = Object.keys(spec.bindings).filter(key => booleanDefault(spec.bindings[key]))
  if (setup && boolProps.length) {
    lines.push('defaults := *props')
    for (const key of boolProps) {
      lines.push(`if defaults.${field(key)} == nil { defaults.${field(key)} = ssr.Some(false) }`)
    }
    lines.push('props = &defaults')
  }

  // The slot parameter type is known once every outlet has been checked.
  const bodyStart = lines.length
  const children = new Map<string, string | IntegratedReference>()
  const temps = new Set()
  const textareas = new Set()
  let loop = 0
  let spread = 0
  let outletID = 0
  const forwarded = new Map<string, string | null>()
  let pending = ''

  const emit = line => {
    if (pending) lines.push(`out.WriteString(${quote(pending)})`)
    pending = ''
    lines.push(line)
  }

  // Evaluate a v-bind record once. Synthetic member reads then use the
  // regular prop type checker and fallthrough attribute renderer.
  const expand = (group, scope, bindings) => {
    const record = node => {
      current = node
      const value = expression(node, scope, models, imports)
      const fields = recordFields(models, value.type)
      const code = 'bound' + spread++
      const name = Symbol(code)
      const binding = { type: value.type, code }
      scope.set(name, binding)
      bindings.push({ binding, rhs: value.code })
      return Object.keys(fields).map(key => [
        key,
        {
          type: 'MemberExpression',
          object: { type: 'Identifier', name },
          property: { type: 'Identifier', name: key },
          loc: node.loc,
          optionalKey: allows(fields[key], 'undefined') ? code + '.' + field(key) : null,
        },
      ])
    }
    if (group.type !== 'ObjectExpression') return record(group)
    if (!group.properties.some(p => p.type === 'SpreadElement')) return properties(group)
    const pairs = new Map()

    for (const prop of group.properties) {
      const entries =
        prop.type === 'SpreadElement'
          ? record(prop.argument)
          : properties({ type: 'ObjectExpression', properties: [prop] })
      for (const [key, expr] of entries) {
        if (expr.optionalKey && pairs.has(key)) throw new Error(`Ambiguous optional spread field ${key}`)
        pairs.set(key, expr)
      }
    }

    return pairs
  }

  // Discover prop names through chains of wrappers before compiling their
  // callers. Conflicting outlets matter only when a caller supplies that key.
  const forward = (key: string, type: string | null) => {
    if (Object.hasOwn(spec.bindings, key)) return
    if (forwarded.has(key) && forwarded.get(key) !== type) {
      forwarded.set(key, null)
    } else {
      forwarded.set(key, type)
    }
  }

  // Vue only inserts _attrs at fallthrough roots. Explicit $attrs works
  // independently of inheritAttrs and preserves its position in v-bind.
  const inputs = (node, scope, target?, direct = false, routeParams?) => {
    const required = new Map(Object.entries<string>(target ? components[target].bindings : {}))
    const args = new Map<string, string>()
    const downstream: Map<string, string | null> = target ? resolve(target).forwarded : new Map()
    const explicit = new Map<string, string>()
    let inherits = false
    scope = new Map(scope)
    const attrs = attributes(scope, models, imports)
    let inherited = 'nil'
    let trailingScope = false
    const groups = calls(node, '_mergeProps') ? node.arguments : [node]

    for (const group of groups) {
      if (group.type === 'NullLiteral') continue
      let part
      if (identifier(group, '_attrs')) {
        part = setup?.inheritAttrs === false ? 'nil' : 'attrs'
        if (part === 'attrs') {
          inherits = true
          explicit.clear()
        }
        if (direct && group === groups.at(-1)) {
          trailingScope = true
        } else {
          part = `scopeIDs.Apply(${part})`
        }
      } else if (
        group.type === 'MemberExpression' &&
        identifier(group.object, '_ctx') &&
        identifier(group.property, '$attrs') &&
        !group.computed
      ) {
        part = 'attrs'
        inherits = true
        explicit.clear()
      } else {
        const extra: [string, object][] = []
        const bindings: SpreadBinding[] = []
        const overwritten: string[] = []

        for (const [key, expr] of expand(group, scope, bindings)) {
          current = expr
          const prop = camelize(key)
          if (routeParams && (prop === 'name' || prop === 'route')) {
            throw new Error('Named RouterView outlets and route overrides are unsupported')
          }
          if (prop === 'className') throw new Error('Use class or :class instead of className')

          if (target && (required.has(prop) || downstream.has(prop))) {
            const type = required.get(prop) ?? downstream.get(prop)
            if (!type) throw new Error(`Conflicting forwarded prop types for ${prop}`)
            const booleanLiteral =
              baseType(type) === 'bool' &&
              expr.type === 'StringLiteral' &&
              (expr.value === '' || expr.value === hyphenate(prop))
            const v = booleanLiteral
              ? { type: 'bool', code: 'true' }
              : expression(expr, scope, models, imports, false, type)
            let code = expect(v, type)
            if (!required.has(prop)) {
              let forwarded = forwardedAttribute(key, type, code, target)
              if (booleanLiteral && !isBooleanAttr(attrName(key))) {
                forwarded += `.WithValue(${quote(expr.value)})`
              }
              extra.push([key, { forwarded, optionalKey: expr.optionalKey }])
              continue
            }
            explicit.set(prop, expr.optionalKey ? `${expr.optionalKey} == nil` : 'false')
            if (expr.optionalKey && args.has(prop)) throw new Error(`Ambiguous optional spread field ${prop}`)
            if (expr.optionalKey && booleanDefault(type)) code = `ssr.Some(ssr.OptionalFlag(${code}))`
            if (args.has(prop)) overwritten.push(args.get(prop)!)
            args.set(prop, code)
          } else {
            extra.push([key, expr])
          }
        }

        part = attrs.local(extra, slotDepth > 0)
        // Even a completely overwritten object is evaluated once.
        for (const { binding, rhs } of bindings) emit(binding.used ? `${binding.code} := ${rhs}` : `_ = ${rhs}`)
        for (const code of overwritten) emit(`_ = ${code}`)
      }
      if (part !== 'nil') inherited = inherited === 'nil' ? part : `ssr.MergeAttrs(${inherited}, ${part})`
    }

    const fallthrough: [string, object][] = []
    for (const param of routeParams ?? []) {
      const key = param.name
      if (args.has(key)) continue // RouterView attributes override route props.
      const type = paramType(param)
      const code = param.optional
        ? `out.Route.${param.repeatable ? 'OptionalList' : 'Optional'}(${quote(key)})`
        : `out.Route.${param.repeatable ? 'Lists' : 'Params'}[${quote(key)}]`

      if (required.has(key)) {
        args.set(key, expect({ type, code }, required.get(key)!))
      } else if (downstream.has(key)) {
        const propType = downstream.get(key)
        if (!propType) throw new Error(`Conflicting forwarded prop types for ${key}`)
        const value = expect({ type, code }, propType)
        fallthrough.push([key, { forwarded: forwardedAttribute(key, propType, value, target) }])
      } else if (components[target].setup?.inheritAttrs !== false) {
        // Undeclared params on layouts fall through to the root element.
        // Vue's SSR attribute renderer omits array values.
        if (param.repeatable) continue
        const binding = Symbol(key)
        scope.set(binding, { type, code })
        fallthrough.push([key, { type: 'Identifier', name: binding }])
      }
    }
    if (fallthrough.length) {
      const routeAttrs = attrs.local(fallthrough)
      inherited = inherited === 'nil' ? routeAttrs : `ssr.MergeAttrs(${routeAttrs}, ${inherited})`
    }

    const missing = [...required.keys()].filter(k => !args.has(k) && !allows(required.get(k)!, 'undefined'))
    if (missing.length) throw new Error(`Missing props for ${target}: ${missing.join(', ')}`)
    for (const [key, type] of required) {
      if (!args.has(key) && booleanDefault(type)) args.set(key, 'ssr.Some(false)')
    }

    if (inherits && target) {
      for (const [key, type] of downstream) forward(key, type)
      const local = 'outletAttrs' + outletID++
      for (const [key, type] of required) {
        if (Object.hasOwn(spec.bindings, key)) continue
        forward(key, type)
        if (!forwardedScalar(type)) continue
        if (inherited !== local) {
          emit(`${local} := ${inherited}`)
          inherited = local
        }
        let fallback = args.get(key) ?? `(${goType(type)})(nil)`
        if (!isOptional(type)) fallback = `ssr.Some[${type}](${fallback})`
        const value = 'outletProp' + outletID++
        emit(`${value} := ssr.TakeProp(&${local}, ${quote(key)}, ${fallback}, ${explicit.get(key) ?? 'true'})`)
        args.set(key, isOptional(type) ? value : '*' + value)
      }
    }

    return { args: Array.from(args, ([key, code]) => `${field(key)}: ${code}`), inherited, trailingScope }
  }

  const integratedInputs = (target: string, contract: IntegratedComponent, node, outer, ids: string[]) => {
    if (scopeID && contract.attributes !== true) throw new Error(`${target} requires unscoped styles`)
    const scope = new Map(outer)
    const attrs = attributes(scope, models, imports)
    const args = new Map<string, string>()
    const groups = calls(node, '_mergeProps') ? node.arguments : [node]
    let inherited = 'nil'

    for (const group of groups) {
      if (group.type === 'NullLiteral') continue

      let part: string
      if (identifier(group, '_attrs')) {
        if (setup.inheritAttrs === false) continue
        if (contract.attributes !== true) {
          throw new Error(
            `${target} needs explicit props and attributes. Use a native HTML wrapper for inherited attributes`,
          )
        }
        part = 'scopeIDs.Apply(attrs)'
      } else {
        const bindings: SpreadBinding[] = []
        const extra: [string, object][] = []
        for (const [key, value] of expand(group, scope, bindings)) {
          if (['key', 'ref', 'ref_for', 'ref_key'].includes(key)) continue
          const listener = /^on[^a-z]/.test(key)
          if (listener && (contract.listeners === true || contract.listeners?.includes(key))) continue
          current = value
          const prop = camelize(key)
          const shape = contract.props.get(prop)
          if (shape) {
            const absent = isOptional(shape.type) && identifier(value, 'undefined')
            if (shape.literals && !absent && !shape.literals.includes(value.value)) {
              throw new Error(
                `Unsupported ${target} prop ${prop}. Expected ${shape.literals.map(value => quote(value)).join(' or ')}`,
              )
            }
            if (args.has(prop)) throw new Error(`Duplicate ${target} prop ${prop}`)
            const read = expression(value, scope, models, imports, false, baseType(shape.type))
            args.set(prop, expect(read, shape.type))
          } else if (!listener && (contract.attributes === true || contract.attributes?.includes(key))) {
            extra.push([key, value])
          } else {
            throw new Error(`Unsupported ${target} prop or attribute ${key}`)
          }
        }

        part = attrs.local(extra, slotDepth > 0)
        for (const { binding, rhs } of bindings) emit(binding.used ? `${binding.code} := ${rhs}` : `_ = ${rhs}`)
      }

      if (part !== 'nil') inherited = inherited === 'nil' ? part : `ssr.MergeAttrs(${inherited}, ${part})`
    }

    for (const [key, shape] of contract.props) {
      if (!args.has(key) && !isOptional(shape.type)) throw new Error(`Missing ${target} prop ${key}`)
    }
    if (ids.length && contract.attributes === true) inherited = `ssr.Scope{${ids.join(', ')}}.Apply(${inherited})`
    return { args: Array.from(args, ([key, value]) => `${field(key)}: ${value}`), inherited }
  }

  const binding = (node, scope) => {
    current = node
    const value = n => expression(n, scope, models, imports)
    if (identifier(node, '_scopeId') && slotDepth) return emit('out.WriteString(slotScope)')
    const form = forms(value, imports)
    if (calls(node, '_ssrRenderDynamicModel')) return emit(form.dynamic(node.arguments))

    if (node.type === 'ConditionalExpression' && calls(node.test, '_ssrIncludeBooleanAttr')) {
      const key = node.consequent.value?.slice(1)
      if (!isBooleanAttr(key) || node.alternate.value !== '') throw new Error('Invalid boolean attribute')
      return emit(`out.BoolAttr(${quote(key)}, ${form.flag(node.test.arguments[0])})`)
    }

    const [arg, second] = node.arguments ?? []
    // Vue emits a bare nullish coalescing expression only for v-html.
    // Normal interpolation always passes through _ssrInterpolate below.
    if (node.type === 'LogicalExpression' && node.operator === '??' && node.right.value === '') {
      const html = value(node.left)
      if (!['string', 'string|undefined'].includes(html.type)) throw new Error('v-html expects a trusted HTML string')
      return emit(`out.WriteString(${display(html, imports)})`)
    }

    if (calls(node, '_ssrInterpolate')) {
      if (
        arg.type === 'ConditionalExpression' &&
        arg.test.operator === 'in' &&
        arg.test.left.value === 'value' &&
        textareas.has(arg.test.right.name) &&
        arg.consequent.type === 'MemberExpression' &&
        identifier(arg.consequent.object, arg.test.right.name) &&
        identifier(arg.consequent.property, 'value') &&
        arg.alternate.type === 'StringLiteral'
      ) {
        return emit(`out.Text(${arg.test.right.name}.TextareaValue(${quote(arg.alternate.value)}))`)
      }

      const v = value(arg)
      return emit(v.write ?? `out.Text(${display(v, imports)})`)
    }

    if (calls(node, '_ssrRenderClass')) {
      return emit(`out.Text(${attributes(scope, models, imports).classes(arg)})`)
    }
    if (calls(node, '_ssrRenderStyle')) {
      return emit(`out.Text(${attributes(scope, models, imports).styleText(arg)})`)
    }
    if (calls(node, '_ssrRenderAttr') && arg.type === 'StringLiteral') {
      const key = quote(attrName(arg.value, true))
      if (second.type === 'NullLiteral') return
      const v = value(second)
      if (isLiteral(v.type)) return
      if (optionalScalar(v.type)) {
        emit(`if value := ${v.code}; value != nil {`)
        emit(`out.Attr(${key}, ssr.OptionalText(value))`)
        emit('}')
      } else {
        emit(`out.Attr(${key}, ${display(v, imports)})`)
      }

      return
    }

    if (calls(node, '_ssrRenderDynamicAttr') && arg.value === 'hidden') {
      const attrs = attributes(scope, models, imports).local([['hidden', second]])
      return emit(`out.Attrs(${attrs})`)
    }

    const svg = second?.type === 'StringLiteral' && isSVGTag(second.value)
    if (calls(node, '_ssrRenderAttrs') && (!second || svg || second.value === 'textarea')) {
      // Vue reads the merged value again for textarea content. Evaluate
      // the bindings once, including fallthrough and optional record keys.
      if (
        second?.value === 'textarea' &&
        arg.type === 'AssignmentExpression' &&
        arg.operator === '=' &&
        temps.has(arg.left.name)
      ) {
        const { inherited } = inputs(arg.right, scope)
        textareas.add(arg.left.name)
        emit(`var ${arg.left.name} ssr.Attrs = ${inherited}`)
        return emit(`out.TextareaAttrs(${arg.left.name})`)
      }

      if (arg.type === 'SequenceExpression') {
        const attrs = form.merged(arg, temps, n => inputs(n, scope).inherited)
        return emit(`out.Attrs(${attrs})`)
      }

      const textarea = second?.value === 'textarea'
      const { inherited: raw, trailingScope } = inputs(arg, scope, null, !textarea)
      const inherited = svg ? `ssr.SVGAttrs(${raw})` : raw
      if (trailingScope) return emit(`out.RootAttrs(${inherited}, scopeIDs)`)
      return emit(`out.${textarea ? 'TextareaAttrs' : 'Attrs'}(${inherited})`)
    }
    throw new Error(`Unsupported SSR binding: ${node.callee?.name ?? node.type}`)
  }

  let needsSuspense = setup?.async
  let suspenseDepth = 0
  let schedules = false
  let slotDepth = 0
  let slotIndex = 0

  const slotTable = (node, scope, childSlots, validateKey?: (key: string) => void) => {
    const table = new Map()
    if (node.type === 'NullLiteral') return childSlots.provide(table)
    const start = lines.length
    const [fixed, dynamic] = calls(node, '_createSlots') ? node.arguments : [node]
    if (fixed.type !== 'ObjectExpression') throw new Error('Expected slot definitions')

    const dynamicName = e => {
      if (e.type === 'ConditionalExpression') return dynamicName(e.consequent) || dynamicName(e.alternate)
      return e.type === 'ObjectExpression' && Object.fromEntries(properties(e)).name?.type !== 'StringLiteral'
    }

    const named =
      fixed.properties.some(p => p.computed) || dynamic?.elements.some(e => calls(e, '_renderList') || dynamicName(e))
    if (named && validateKey) throw new Error('Expected static integration slot names')
    const container = 'provided' + slotIndex
    const provider = named && childSlots.namedProvider(container)
    if (provider) {
      slotIndex++
      emit(`${container} := ${provider.declaration}{}`)
    }

    const propType = key => provider?.type ?? childSlots.dynamicType ?? childSlots.scoped.get(key)?.type

    const register = (key, fn, inner = scope) => {
      validateKey?.(key)
      const callback = calls(fn, '_withCtx') && fn.arguments[0]
      const branch = callback?.body?.body?.[0]
      // Vue emits both SSR and VNode implementations. Only lower the push branch.
      if (branch?.type !== 'IfStatement' || !identifier(branch.test, '_push') || callback.params.length !== 4) {
        throw new Error('Expected an SSR slot with one props parameter')
      }
      const type = propType(key)
      const code = (named ? container : 'slot' + slotIndex) + 'Props'
      const bindings = slotBindings(inner, callback.params[0], type, code, models)
      let assignment
      if (named) {
        const name = typeof key === 'string' ? quote(key) : expect(expression(key, inner, models, imports), 'string')
        assignment = type ? `${container}[${name}] = ` : `${container}.Set(${name}, `
      } else {
        if (!table.has(key)) table.set(key, 'slot' + slotIndex++)
        assignment = table.get(key) + ' = '
      }

      emit(`${assignment}func(out *ssr.Buffer, slotScope string${type ? ', ' + code + ' ' + type : ''}) {`)
      slotDepth++
      statements(branch.consequent.body, bindings)
      slotDepth--
      emit(named && !type ? '})' : '}')
    }

    const conditional = (entry, inner = scope) => {
      if (identifier(entry, 'undefined')) return

      if (entry.type === 'ConditionalExpression') {
        const guard = condition(entry.test, inner, models, imports)
        emit(`if ${guard.code} {`)
        conditional(entry.consequent, branch(inner, guard.yes))
        if (!identifier(entry.alternate, 'undefined')) {
          emit('} else {')
          conditional(entry.alternate, branch(inner, guard.no))
        }

        emit('}')
        return
      }

      if (calls(entry, '_renderList')) {
        return renderList(entry.arguments, inner, false, (body, local) => {
          if (body.length !== 1 || body[0].type !== 'ReturnStatement') throw new Error('Expected v-for slot')
          conditional(body[0].argument, local)
        })
      }

      const { name, fn } = Object.fromEntries(properties(entry))
      register(name.type === 'StringLiteral' ? name.value : name, fn, inner)
    }

    for (const prop of fixed.properties) {
      if (prop.type !== 'ObjectProperty') throw new Error('Unsupported slot definition')
      const key = prop.computed ? prop.key : (prop.key.name ?? prop.key.value)
      if (key !== '_') register(key, prop.value)
    }
    if (dynamic) {
      if (dynamic.type !== 'ArrayExpression') throw new Error('Unsupported dynamic slots')
      for (const entry of dynamic.elements) conditional(entry)
    }
    if (named) return provider.value
    // Both branches of a conditional may provide the same named slot.
    lines.splice(
      start,
      0,
      ...Array.from(table, ([key, name]) => {
        const type = propType(key)
        return `var ${name} func(*ssr.Buffer, string${type ? ', ' + type : ''})`
      }),
    )
    return childSlots.provide(table)
  }

  const outlet = (node, scope) => {
    const [source, key, props, fallback] = node.arguments
    if (source.type !== 'MemberExpression' || !identifier(source.property, '$slots')) {
      throw new Error('Expected a slot outlet')
    }
    const id = node.arguments[6]
    let forwarded = '""'
    if (id && id.type !== 'NullLiteral') {
      const local = quote(scopeID + '-s')
      if (scopeID && id.value === scopeID + '-s') {
        forwarded = local
      } else if (slotDepth && identifier(id, '_scopeId')) {
        forwarded = 'slotScope'
      } else if (
        slotDepth &&
        scopeID &&
        id.operator === '+' &&
        id.left.value === scopeID + '-s' &&
        identifier(id.right, '_scopeId')
      ) {
        forwarded = local + ' + slotScope'
      } else {
        throw new Error('Unsupported slot scope')
      }
    }

    const local = new Map(scope)
    const bindings: SpreadBinding[] = []
    const pairs = expand(props, local, bindings)
    const render = contract.outlet(key, pairs, n => expression(n, local, models, imports))
    for (const { binding, rhs } of bindings) emit(`${binding.code} := ${rhs}`)
    const method = calls(node, '_ssrRenderSlotInner') ? 'TransitionSlot' : 'Slot'
    const slot = `${render}, ${forwarded}`
    if (fallback.type === 'NullLiteral') return emit(`out.${method}(${slot}, nil)`)
    if (fallback.type !== 'ArrowFunctionExpression') throw new Error('Unsupported slot fallback')
    emit(`out.${method}(${slot}, func() {`)
    statements(fallback.body.body, scope)
    emit('})')
  }

  const integratedReference = (name: string): IntegratedReference | undefined => {
    const contract = setup?.integrated.get(name)
    if (contract) return { name, contract }
  }

  const renderChild = (target: string, args: string[], inherited: string, provided: string, ids: string[]) => {
    const childSetup = components[target].setup
    const child = resolve(target)
    schedules ||= child.schedules
    if (!suspenseDepth && child.needsSuspense) needsSuspense = true
    if (childSetup?.async) {
      schedules = true
      emit('out.Schedule(func(out *ssr.Buffer) {')
    }
    const type = childSetup ? childSetup.props?.replace(/^\*/, '&') : target + 'Bindings'
    const input = type ? `, ${type}{${args.join(', ')}}` : ''
    emit(`render${target}With(out${input}, ${inherited}, ${provided}, ssr.Scope{${ids.join(', ')}})`)
    if (childSetup?.async) emit('})')
  }

  const child = (node, scope, selected?: string | IntegratedReference, routeParams?, layoutSlot = false) => {
    const [ref, props, slots, parent, slotted] = node.arguments
    const reference = selected ?? children.get(ref.name)
    if (!reference || !identifier(parent, '_parent') || (slotted && !(slotDepth && identifier(slotted, '_scopeId')))) {
      throw new Error('Expected a static component')
    }

    const ids = layoutSlot
      ? ['Slotted: slotScope']
      : [scopeID && 'Owner: ' + quote(scopeID), slotted && 'Slotted: slotScope'].filter(Boolean)
    const target = typeof reference === 'string' ? reference : reference.name
    const integrated = typeof reference === 'string' ? undefined : reference.contract

    if (!integrated && setup?.router.has(target)) {
      if (target === 'Layout') {
        suspenseDepth++
        const content = slotTable(
          slots,
          scope,
          {
            scoped: new Map(),
            provide: table => table.get('default'),
          },
          key => {
            if (key !== 'default') throw new Error('Layout requires a default slot')
          },
        )
        if (!content) throw new Error('Layout requires a default slot')
        emit('switch out.Route.Name {')
        for (const group of viewCases(setup.routes, setup.outlets)) {
          if (!group.layout) continue
          emit(`case ${group.names.map(quote).join(', ')}:`)
          const layout = resolve(group.layout)
          const { args, inherited } = inputs({ type: 'NullLiteral' }, scope, group.layout)
          const provided = layout.contract.provide([['default', content]])
          renderChild(group.layout, args, inherited, provided, ids)
        }
        suspenseDepth--
        emit(`default: ${content}(out, "")`)
        return emit('}')
      }
      if (target === 'RouterView' || target === 'Page') {
        if (slots.type !== 'NullLiteral') throw new Error('RouterView slots are unsupported')
        emit('switch out.Route.Name {')
        for (const group of viewCases(setup.routes, setup.outlets)) {
          emit(`case ${group.names.map(quote).join(', ')}:`)
          suspenseDepth++
          child(node, scope, group.component, group.params)
          suspenseDepth--
        }

        emit('default: out.WriteString("<!---->")')
        return emit('}')
      }

      const [destination, params] = linkProps(setup.routes, setup.outlets, props, slots, (expr, type) =>
        expect(expression(expr, scope, models, imports, false, baseType(type)), type),
      )
      const provided = slotTable(slots, scope, slotContract(target, models))
      return emit(`out.RouterLink(${destination}, ${params}, ${provided}, ssr.Scope{${ids.join(', ')}})`)
    }

    if (!integrated && target === 'ClientOnly' && setup?.clientOnly) {
      const provided = slotTable(slots, scope, slotContract(target, models))
      const fallback = provided === 'nil' ? 'nil' : `${provided}.Get("fallback")`
      const groups = calls(props, '_mergeProps') ? props.arguments : [props]
      const visible = groups.some(
        group =>
          group.type === 'ObjectExpression' &&
          group.properties.some(prop => prop.key?.name === 'when' && prop.value?.value === 'visible'),
      )
      if (visible) {
        emit('out.WriteString("<div")')
        emit(`out.RootAttrs(nil, ssr.Scope{${ids.join(', ')}})`)
        emit(`out.WriteByte('>')`)
      }

      emit(`out.Slot(${fallback}, "", nil)`)
      if (visible) emit('out.WriteString("</div>")')
      return
    }

    if (!integrated && target === 'ErrorBoundary' && setup?.children.get('ErrorBoundary') === target) {
      const groups = calls(props, '_mergeProps') ? props.arguments : [props]
      for (const group of groups) {
        if (group.type === 'NullLiteral' || identifier(group, '_attrs')) continue
        if (
          group.type !== 'ObjectExpression' ||
          properties(group).some(
            ([key]) => !['key', 'ref', 'onError', 'retryOnClient', 'retry-on-client'].includes(key),
          )
        ) {
          throw new Error('ErrorBoundary accepts retry-on-client and @error')
        }
      }

      schedules = true
      emit('out.Schedule(func(out *ssr.Buffer) {')
      suspenseDepth++
      const args = slotTable(
        slots,
        scope,
        {
          scoped: new Map([['error', { type: '*ssr.BoundarySlot' }]]),
          provide: table => `${table.get('default') ?? 'nil'}, ${table.get('error') ?? 'nil'}`,
        },
        key => {
          if (key !== 'default' && key !== 'error') throw new Error('Use #default or #error with ErrorBoundary')
        },
      )
      suspenseDepth--
      emit(`out.ErrorBoundary(${args})`)
      return emit('})')
    }

    if (integrated) {
      const provide = (key: string) => {
        if (!integrated.slots.has(key)) throw new Error(`Unsupported slot ${key} for ${target}`)
      }
      const fixed = calls(slots, '_createSlots') ? slots.arguments[0] : slots
      const supplied = new Set(
        fixed.type === 'ObjectExpression'
          ? fixed.properties.filter(prop => !prop.computed).map(prop => prop.key?.name ?? prop.key?.value)
          : [],
      )
      for (const [key, required] of integrated.slots) {
        if (required && !supplied.has(key)) throw new Error(`${target} requires the ${key} slot`)
      }

      const { args, inherited } = integratedInputs(target, integrated, props, scope, ids)
      const provided = slotTable(slots, scope, slotContract(target, models), provide)
      return emit(`${integrated.code}(out, ${integrated.propsType}{${args.join(', ')}}, ${inherited}, ${provided})`)
    }

    const { args, inherited } = inputs(props, scope, target, false, routeParams)
    const childComponent = resolve(target)
    const provided = slotTable(slots, scope, childComponent.contract)
    renderChild(target, args, inherited, provided, ids)
  }

  // Compile a finite choice of targets. Every arm goes through prop and
  // slot checking, even if a particular request never selects it.
  const dynamicComponent = (node, scope, checking) => {
    const [, vnode, parent, slotted] = node.arguments
    if (!calls(vnode, '_createVNode') || !calls(vnode.arguments[0], '_resolveDynamicComponent')) {
      throw new Error('Expected a dynamic component')
    }

    const [selector, props, slots] = vnode.arguments

    const select = (value, local) => {
      current = value
      if (value.type === 'ConditionalExpression') {
        const guard = condition(value.test, local, models, imports)
        emit(`if ${guard.code} {`)
        select(value.consequent, branch(local, guard.yes))
        emit('} else {')
        select(value.alternate, branch(local, guard.no))
        emit('}')
        return
      }
      if (value.type === 'NullLiteral') return emit('out.SlotText(ssr.EmptyComment)')
      if (checking) emit('out.SlotContent()')
      if (value.type === 'MemberExpression' && identifier(value.object, '_ctx') && !value.computed) {
        const target = value.property.name
        const component = name => {
          const reference = setup.children.get(name) ?? integratedReference(name)
          child({ arguments: [null, props, slots, parent, slotted] }, local, reference)
        }
        const choice = setup?.selectors.get(target)
        if (choice) {
          choice.used = true
          emit(`if ${choice.code} {`)
          component(choice.yes)
          emit('} else {')
          component(choice.no)
          return emit('}')
        }

        if (setup?.children.has(target) || setup?.integrated.has(target)) return component(target)
      }

      const tag = value.value
      if (
        value.type !== 'StringLiteral' ||
        !/^(?:div|p|span|section|article|aside|main|header|footer|nav|button|strong|em|small|h[1-6]|ul|ol|li)$/.test(
          tag,
        )
      ) {
        throw new Error(
          'Use imported components or supported literal HTML tags in :is, optionally selected with a ternary',
        )
      }
      if (scopeID) throw new Error('Use an unscoped wrapper for dynamic HTML tags')
      const { inherited, trailingScope } = inputs(props, local, null, true)
      pending += '<' + tag
      emit(trailingScope ? `out.RootAttrs(${inherited}, scopeIDs)` : `out.Attrs(${inherited})`)
      pending += '>'
      if (slots.type !== 'NullLiteral') {
        const provided = slotTable(slots, local, slotContract(tag, models))
        emit(`out.ElementSlot((${provided}).Get("default"))`)
      }

      pending += `</${tag}>`
    }

    select(selector.arguments[0], scope)
  }

  const pushTemplate = (arg, scope, checking) => {
    const parts = arg.quasis.map(part => part.value.cooked)
    if (parts.includes(null)) throw new Error('Invalid template literal')
    // Vue tests each push for comment-only content before choosing a fallback.
    // A fragment containing interpolations needs that check after escaping.
    const possibleComments = checking && parts[0].startsWith('<!--') && parts.at(-1).endsWith('-->')
    if (possibleComments) {
      if (!arg.expressions.length) {
        emit(`out.SlotText(${quote(parts[0])})`)
        return true
      }

      emit('out.SlotFragment(func(out *ssr.Buffer) {')
    } else if (checking) {
      emit('out.SlotContent()')
    }

    for (const [i, part] of parts.entries()) {
      pending += part
      if (arg.expressions[i]) binding(arg.expressions[i], scope)
    }
    if (possibleComments) emit('})')
    return possibleComments
  }

  const renderList = ([source, callback], scope, checking, renderBody = statements) => {
    if (callback.type !== 'ArrowFunctionExpression') throw new Error('Expected a v-for callback')
    const [item, second, third] = callback.params
    const inner = new Map(scope)
    const n = loop++
    const index = 'i' + n
    const aliases: {
      code: string
      type: string
      used?: boolean
    }[] = []

    const bind = (param, type, code) => {
      if (param.type !== 'Identifier') throw new Error('Expected a simple v-for alias')
      const binding = { type, code }
      inner.set(param.name, binding)
      aliases.push(binding)
    }

    let list
    if (source.type === 'NumericLiteral') {
      if (!Number.isSafeInteger(source.value) || third) {
        throw new Error('Numeric v-for expects a nonnegative integer literal and at most two aliases')
      }
      list = String(source.value)
      bind(item, 'int', `(${index} + 1)`)
      if (second) bind(second, 'int', index)
    } else if (source.type === 'ObjectExpression') {
      // Only literal keys have a statically known enumeration order. Go maps
      // and the order of fields in a decoded struct cannot preserve JS order.
      const pairs = properties(source)
      const keys = pairs.map(([key]) => key)
      if (
        !keys.length ||
        keys.some(k => !/^[a-zA-Z_]\w*$/.test(k) || k === '__proto__') ||
        new Set(keys).size !== keys.length
      ) {
        throw new Error('Expected unique named v-for keys')
      }

      const values = pairs.map(([, expr]) => expression(expr, scope, models, imports))
      const type = values[0].type === 'int' ? 'float64' : values[0].type
      if (!['float64', 'bool', 'string'].includes(type)) throw new Error('Expected scalar v-for values')
      const items = values.map((v, i) => `{${quote(keys[i])}, ${expect(v, type)}}`)
      list = 'entries' + n
      emit(`${list} := []struct { Key string; Value ${type} }{${items.join(', ')}}`)
      bind(item, type, `${list}[${index}].Value`)
      if (second) bind(second, 'string', `${list}[${index}].Key`)
      if (third) bind(third, 'int', index)
    } else {
      const v = expression(source, scope, models, imports)
      const array = baseType(v.type)
      if (!isArray(array) || third) throw new Error('Array v-for expects an item and optional index')
      list = v.code
      if (isOptional(v.type) || v.code.includes('(') || !['Identifier', 'MemberExpression'].includes(source.type)) {
        list = 'items' + n
        const items = isOptional(v.type) ? `ssr.Coalesce(${v.code}, func() ${array} { return nil })` : v.code
        emit(`${list} := ${items}`)
      }

      const element = array.slice(2)
      const fields = models.get('*' + element)
      const at = `${list}[${index}]`

      if (item.type === 'ObjectPattern' && fields) {
        for (const prop of item.properties) {
          const key = prop.key?.name
          if (prop.type !== 'ObjectProperty' || prop.computed || !Object.hasOwn(fields, key)) {
            throw new Error('Expected a known v-for record field')
          }
          bind(prop.value, fields[key], `${at}.${field(key)}`)
        }
      } else {
        bind(item, fields ? '*' + element : element, fields ? '&' + at : at)
      }
      if (second) bind(second, 'int', index)
    }

    emit(`for ${index} := range ${list} {`)
    const header = lines.length - 1
    renderBody(callback.body.body, inner, checking)
    emit('}')
    if (!aliases.some(a => a.used)) lines[header] = `for range ${list} {`
  }

  // Once an unconditional push supplies content, the rest of the block
  // (including its loops) can write directly into the page.
  const statements = (nodes, scope, checking = slotDepth > 0) => {
    for (const node of nodes) {
      current = node.test ?? node

      if (
        node.type === 'VariableDeclaration' &&
        node.kind === 'let' &&
        node.declarations.every(d => !d.init && /^_temp\d+$/.test(d.id.name))
      ) {
        for (const d of node.declarations) temps.add(d.id.name)
      } else if (node.type === 'VariableDeclaration' && node.declarations.length === 1) {
        const { id, init } = node.declarations[0]
        if (!calls(init, '_resolveComponent')) throw new Error('Unsupported SSR declaration')
        const tag = init.arguments[0].value
        const pascal = capitalize(camelize(tag))
        const target = setup?.children.get(tag) ?? setup?.children.get(pascal)
        const integrated = integratedReference(tag) ?? integratedReference(pascal)
        const external = setup?.router.has(tag) || integrated
        if (!target && !external && !spec.globals?.has(tag)) {
          throw new Error(`Unknown component ${tag}`)
        }
        children.set(id.name, target ?? integrated ?? tag)
      } else if (node.type === 'IfStatement') {
        const guard = condition(node.test, scope, models, imports)
        emit(`if ${guard.code} {`)
        statements(node.consequent.body, branch(scope, guard.yes), checking)
        if (node.alternate) {
          emit('} else {')
          statements(node.alternate.body ?? [node.alternate], branch(scope, guard.no), checking)
        }

        emit('}')
      } else if (calls(node.expression, '_ssrRenderList')) {
        renderList(node.expression.arguments, scope, checking)
      } else if (calls(node.expression, '_ssrRenderVNode')) {
        dynamicComponent(node.expression, scope, checking)
      } else if (calls(node.expression, '_ssrRenderTeleport')) {
        const [, render, to, disabled] = node.expression.arguments
        const target = expect(expression(to, scope, models, imports), 'string')
        const inline = expect(expression(disabled, scope, models, imports), 'bool')
        emit(`out.Teleport(${target}, ${inline}, func() {`)
        statements(render.body.body, scope, checking)
        emit('})')
      } else if (calls(node.expression, '_ssrRenderSuspense')) {
        const slots = Object.fromEntries(properties(node.expression.arguments[1]))
        if (slots.default?.type !== 'ArrowFunctionExpression') throw new Error('Suspense requires a default slot')
        // Buffered SSR resolves the default branch. The fallback runs in Vue during client navigation.
        suspenseDepth++
        statements(slots.default.body.body, scope, checking)
        suspenseDepth--
      } else if (calls(node.expression, '_ssrRenderSlot') || calls(node.expression, '_ssrRenderSlotInner')) {
        outlet(node.expression, scope)
      } else if (calls(node.expression, '_push')) {
        const [arg] = node.expression.arguments
        if (calls(arg, '_ssrRenderComponent')) {
          if (checking) emit('out.SlotContent()')
          checking = false
          child(arg, scope)
        } else if (arg.type === 'TemplateLiteral') {
          checking = pushTemplate(arg, scope, checking)
        } else {
          throw new Error('Unsupported raw HTML output')
        }
      } else {
        throw new Error(`Unsupported SSR statement: ${node.expression?.callee?.name ?? node.type}`)
      }
    }
  }

  const ctx = setup
    ? { members: setup.members }
    : {
        type: name + 'Bindings',
        code: 'ctx',
        members: new Map([['$injections', { type: 'pluginServices', services }]]),
      }
  const scope = new Map<string, any>([['_ctx', ctx], ...assets])

  try {
    statements(body, scope)
    if (needsSuspense && spec.exported) {
      throw new Error('Wrap async setup in a <Suspense> ancestor before exporting the render root')
    }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const diagnostic = error as Error & { sourceLoc?: { start?: object } }
    diagnostic.sourceLoc = location(diagnostic.sourceLoc?.start ?? current?.loc?.start)
    throw error
  }
  emit('}')

  if (setup) {
    const locals = setup.locals.map(
      ({ binding, code, rhs, statement }) => statement ?? (binding.used ? `${code} := ${rhs}` : `_ = ${rhs}`),
    )
    if (setup.prefetch?.length) {
      locals.unshift('var pendingQueries ssr.QueryBatch')
      locals.push('pendingQueries.Resolve(out)', 'if out.Err() != nil { return }', ...setup.prefetch)
    }
    lines.splice(bodyStart, 0, ...locals, ...(setup.head ?? []))
  }

  lines.splice(
    bodyStart,
    0,
    schedules ? 'defer out.Finish()' : '',
    `render${name}With(out${pass}, nil, ${contract.provide([])}, ssr.Scope{})`,
    '}',
    '',
    contract.declaration(),
    `func render${name}With(out *ssr.Buffer${input}, attrs ssr.Attrs, slots ${contract.type}, scopeIDs ssr.Scope) {`,
  )

  return { code: lines.join('\n'), contract, schedules, needsSuspense, forwarded }
}

const lower = (
  {
    records = {},
    components = {},
    readComponent,
    services = new Map(),
    modules = {},
    pages,
    development = false,
    ...options
  }: Omit<CompileOptions, 'packageName'>,
  symbols: ModuleSymbols,
) => {
  if (pages) {
    for (const name of Object.keys(pages.components)) {
      if (Object.hasOwn(components, name)) throw new Error(`Conflicting page component ${name}`)
    }

    components = { ...components, ...pages.components }
    modules = { ...modules, ...pages.modules }
  }

  const registry = integrationRegistry(options, nativeModules)
  const imports = new Set<string>()
  const models = new Map(Object.entries(records).map(([name, fields]) => ['*' + name, fields]))
  registerServiceRecords(models, services)
  models.set('*ssr.BoundarySlot', { error: '*apperror.Error', clearBoundaryError: 'function' })
  models.set('*apperror.Error', { status: 'int', statusText: 'string', message: 'string' })
  const { files, prepared } = prepareScripts(
    components,
    modules,
    models,
    imports,
    pages,
    symbols,
    registry,
    readComponent,
    services,
  )
  for (const [name, spec] of Object.entries(prepared)) {
    if (!spec.setup) models.set(name + 'Bindings', spec.bindings)
  }

  // Check children before typing a parent's slot parameters, independent of
  // registration order. Preserve registration order in generated source.
  const compiled = new Map()

  const resolve = name => {
    if (compiled.get(name)) return compiled.get(name)
    if (compiled.has(name)) throw new Error(`Recursive component ${name} is unsupported`)
    const spec = prepared[name]
    compiled.set(name, null)
    const result = diagnose(spec.filename, spec.original ?? spec.source, () =>
      component(
        name,
        spec,
        prepared,
        files.get(spec.outputFilename ?? spec.filename).models,
        imports,
        resolve,
        development,
        services,
      ),
    )
    compiled.set(name, result)
    return result
  }

  for (const [name, spec] of Object.entries(prepared)) {
    files.get(spec.outputFilename ?? spec.filename).renders.push(resolve(name).code)
  }

  registry.verify()
  return { files, imports, packageNames: { [routerPackage]: 'router' }, packageAliases: registry.packageAliases }
}

const outputName = filename => {
  // The matcher represents the whole page tree. Brackets are illegal in
  // Go import paths, so [id].go.vue becomes param_id.vue.go.
  if (filename === 'src/pages') return 'router.go'
  if (filename.startsWith('src/pages/') && filename.endsWith('.go.vue')) {
    filename = filename.slice(0, -'.go.vue'.length).split('/').map(pagePart).join('/') + '.go.vue'
  }

  if (filename.startsWith('.go-ssr/templates/')) {
    filename = 'src/go-ssr/' + filename.slice('.go-ssr/'.length)
  }

  validateSourcePath(filename, ['ts', 'vue'])
  return filename.slice(4).replace(/\.go\.(vue|ts)$/, '.$1.go')
}

export const { compile, compileFiles, writeGenerated } = createCompiler<CompileOptions>(
  '@go-ssr/compiler-vue',
  outputName,
  lower,
)
export { sharedPlugin, pluginServices, pluginServicesForFiles, type ServiceType } from './plugins.js'

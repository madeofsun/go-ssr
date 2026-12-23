import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SourceMapConsumer } from 'source-map-js'
import { babelParse, compileTemplate, parse } from 'vue/compiler-sfc'
import { ElementTypes, NodeTypes } from '@vue/compiler-dom'
import { isBooleanAttr, isSVGTag, camelize } from '@vue/shared'
import { attributes, attrName, properties } from './attributes.js'
import { forms } from './forms.js'
import { allows, baseType, isArray, isLiteral, isOptional, optionalScalar } from './types.js'
import type { ComponentSource, Pages } from './router.js'
import { prepareScripts } from './setup.js'
import { condition, display, expect, expression, field } from './expressions.js'
import { branch } from './flow.js'
import { recordFields } from './spread.js'
import { linkProps, paramType, viewCases } from './router.js'
import { slotBindings, slotContract } from './slots.js'
import { vuetifyProps } from './vuetify.js'
import { diagnose, failure } from './diagnostics.js'
import { generatedBanner, splitFiles } from './output.js'

export { fileRoutes } from './router.js'
export { writeGenerated } from './output.js'
export { CompilerDiagnostic, formatDiagnostic, runGenerator } from './diagnostics.js'
export { vueGoBoundaries } from './vite.js'

export type CompileOptions = {
  packageName: string
  components?: Record<string, ComponentSource>
  modules?: Record<string, string>
  records?: Record<string, Record<string, string>>
  pages?: Pages
}

type SpreadBinding = { binding: { code: string; used?: boolean }; rhs: string }

const quote = JSON.stringify
const identifier = (node, name) => node?.type === 'Identifier' && node.name === name
const calls = (node, name) => node?.type === 'CallExpression' && identifier(node.callee, name)

// Check directives before Vue drops browser-only operations such as :key.
const checkTemplate = node => {
  for (const prop of node.props ?? []) {
    if (prop.type !== NodeTypes.DIRECTIVE) continue
    const fail = message => {
      throw failure(prop, message)
    }

    if (
      !['if', 'else-if', 'else', 'for', 'bind', 'on', 'slot', 'model', 'show', 'text', 'html', 'once', 'memo'].includes(
        prop.name,
      )
    ) {
      fail(`Unsupported directive v-${prop.name}`)
    }

    if (prop.name === 'text' && (node.tagType !== ElementTypes.ELEMENT || prop.arg || prop.modifiers.length)) {
      fail('Use plain v-text on a native element')
    }

    if (prop.name === 'html') {
      if (node.tagType !== ElementTypes.ELEMENT || prop.arg || prop.modifiers.length || !prop.exp?.content) {
        fail('Use plain v-html with a trusted HTML string on a native element')
      }
      if (
        node.children.length ||
        node.props.some(p => p.type === NodeTypes.DIRECTIVE && ['text', 'model'].includes(p.name))
      ) {
        fail('v-html must be the only source of element content')
      }
    }

    // Vue strips these cache hints from SSR. Keep the browser dependency list
    // side-effect free even though the generated server code never reads it.
    if (prop.name === 'once' && (prop.exp || prop.arg || prop.modifiers.length)) fail('Expected plain v-once')
    if (prop.name === 'memo') {
      const deps = prop.exp?.ast
      if (
        prop.arg ||
        prop.modifiers.length ||
        deps?.type !== 'ArrayExpression' ||
        !deps.elements.every(item => item?.type === 'Identifier')
      ) {
        fail('Expected v-memo with an array of binding names')
      }
    }

    if (prop.name === 'model') {
      if (!['input', 'textarea', 'select'].includes(node.tag) || prop.arg) {
        fail('v-model requires a native input, textarea or select')
      }
      if (prop.modifiers.some(m => !['trim', 'lazy', 'number'].includes(m.content)))
        fail('Unsupported v-model modifier')
      if (!/^[\w$]+(\.[\w$]+)*$/.test(prop.exp?.content ?? '')) fail('Expected a simple v-model field path')
    }

    if (prop.name === 'show' && (prop.arg || prop.modifiers.length)) fail('Expected plain v-show')

    if (prop.name === 'bind') {
      if (['TransitionGroup', 'transition-group'].includes(node.tag) && prop.arg?.content === 'tag') {
        fail('Use a static TransitionGroup tag')
      }
      if (!prop.arg && prop.exp && !prop.modifiers.length) continue
      if (!prop.arg?.isStatic || prop.modifiers.length) fail('Expected a static attribute name')
      if (prop.arg.content === 'key' && !/^[a-zA-Z]\w*(\.\w+)*$/.test(prop.exp?.content ?? '')) {
        fail('Expected a simple :key field path')
      }
    }
  }

  for (const child of node.children ?? []) checkTemplate(child)
}

// Use Vue's own SSR transforms for whitespace, static escaping, comments and
// fragment placement. Parse the compiler output as data. Never execute it.
const ssrBody = ({ source, filename, original = source }) => {
  const { descriptor, errors } = parse(source, { filename })
  if (errors.length) throw errors[0]
  const { template, styles } = descriptor
  if (!template || template.src || template.lang) throw new Error('Expected an inline HTML template')

  // Match @vitejs/plugin-vue's production ID for project-relative filenames.
  const scoped = styles.some(style => style.scoped)
  const id = hash('sha256', filename.replaceAll('\\', '/') + original, 'hex').slice(0, 8)
  checkTemplate(template.ast)
  const result = compileTemplate({
    filename,
    source: template.content,
    id,
    scoped,
    slotted: descriptor.slotted,
    ssr: true,
    isProd: true,
    ssrCssVars: [],
    compilerOptions: { comments: false },
  })
  if (result.errors.length) throw result.errors[0]
  // Preserve assertions as AST nodes so the native expression checker can
  // reject them at the template source location.
  const { program } = babelParse(result.code, { sourceType: 'module', plugins: ['typescript'] })
  const body = program.body.filter(node => node.type !== 'ImportDeclaration')
  if (
    body.length !== 1 ||
    body[0].type !== 'ExportNamedDeclaration' ||
    body[0].declaration?.type !== 'FunctionDeclaration' ||
    !identifier(body[0].declaration.id, 'ssrRender')
  ) {
    throw new Error('Unsupported Vue SSR module shape')
  }

  // Vue's generated SSR code can map a call to just the first token of
  // the original expression. Recover its full span from the SFC on error.
  const expressionAt = (node, offset) => {
    if (node.type !== NodeTypes.ROOT && (offset < node.loc.start.offset || offset >= node.loc.end.offset)) return
    if (node.type === NodeTypes.INTERPOLATION) return node.content.loc
    for (const prop of node.props ?? []) {
      if (prop.exp && offset >= prop.exp.loc.start.offset && offset < prop.exp.loc.end.offset) return prop.exp.loc
    }
    for (const child of node.children ?? []) {
      const loc = expressionAt(child, offset)
      if (loc) return loc
    }
  }

  const location = pos => {
    const start = template.loc.start
    if (!pos || !result.map) return { start }
    const map = new SourceMapConsumer(result.map)
    const next = map.originalPositionFor({ ...pos, bias: SourceMapConsumer.LEAST_UPPER_BOUND })
    const source = next.line ? next : map.originalPositionFor(pos)
    if (!source.line) return { start }
    const offset = template.content
      .split('\n', source.line - 1)
      .reduce((offset, line) => offset + line.length + 1, start.offset + source.column)
    return (
      expressionAt(template.ast, offset) ?? {
        start: {
          line: start.line + source.line - 1,
          column: source.column + (source.line === 1 ? start.column - 1 : 0),
        },
      }
    )
  }

  return { body: body[0].declaration.body.body, scopeID: scoped ? 'data-v-' + id : '', location }
}

// Vue casts absent Boolean props to false. An explicitly bound undefined
// stays undefined. Nested record fields never undergo prop casting.
const booleanDefault = type => allows(type, 'undefined') && baseType(type) === 'bool'

const component = (name, spec, components, models, imports, resolve) => {
  const lines: string[] = []
  const contract = slotContract(name, models)
  const { setup } = spec
  const { body, scopeID, location } = ssrBody(spec)
  let current

  if (!setup) {
    lines.push(`type ${name}Bindings struct {`)
    for (const [key, type] of Object.entries<string>(spec.bindings)) {
      if (
        !models.has(type) &&
        !['string', 'int', 'bool', 'float64', '[]string', '[]bool', '[]float64'].includes(type) &&
        !(type.startsWith('[]') && models.has('*' + type.slice(2)))
      ) {
        throw new Error(`Unknown binding type ${type}`)
      }
      lines.push(`${field(key)} ${type}`)
    }
    lines.push('}')
  }

  const input = setup ? (setup.props ? ', props ' + setup.props : '') : ', ctx ' + name + 'Bindings'
  const pass = input ? (setup ? ', props' : ', ctx') : ''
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
  const signature = lines.length
  const setupStart = lines.length
  const children = new Map()
  const temps = new Set()
  const textareas = new Set()
  let loop = 0
  let spread = 0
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

  // Vue only inserts _attrs at fallthrough roots. Explicit $attrs works
  // independently of inheritAttrs and preserves its position in v-bind.
  const inputs = (node, scope, target?, direct = false, routeParams?) => {
    const required = new Map(Object.entries<string>(target ? components[target].bindings : {}))
    const args = new Map()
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
        if (direct && group === groups.at(-1)) trailingScope = true
        else part = `scopeIDs.Apply(${part})`
      } else if (
        group.type === 'MemberExpression' &&
        identifier(group.object, '_ctx') &&
        identifier(group.property, '$attrs') &&
        !group.computed
      ) {
        part = 'attrs'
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

          if (target && required.has(prop)) {
            const type = required.get(prop)!
            const v = expression(expr, scope, models, imports, false, type)
            let code = expect(v, type)
            if (expr.optionalKey && args.has(prop)) throw new Error(`Ambiguous optional spread field ${prop}`)
            if (expr.optionalKey && booleanDefault(type)) code = `ssr.Some(ssr.OptionalFlag(${code}))`
            if (args.has(prop)) overwritten.push(args.get(prop))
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

    return { args: Array.from(args, ([key, code]) => `${field(key)}: ${code}`), inherited, trailingScope }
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
  let slotDepth = 0
  let slotIndex = 0

  const slotTable = (node, scope, childSlots) => {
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
    const container = 'provided' + slotIndex
    const provider = named && childSlots.namedProvider(container)
    if (provider) {
      slotIndex++
      emit(`${container} := ${provider.declaration}{}`)
    }

    const propType = key => provider?.type ?? childSlots.dynamicType ?? childSlots.scoped.get(key)?.type

    const register = (key, fn, inner = scope) => {
      const callback = calls(fn, '_withCtx') && fn.arguments[0]
      const branch = callback?.body?.body?.[0]
      // Vue emits both SSR and VNode implementations. Only lower the push branch.
      if (branch?.type !== 'IfStatement' || !identifier(branch.test, '_push') || callback.params.length !== 4)
        throw new Error('Expected an SSR slot with one props parameter')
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
      emit(`${assignment}func(slotScope string${type ? ', ' + code + ' ' + type : ''}) {`)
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
        return `var ${name} func(string${type ? ', ' + type : ''})`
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
      if (scopeID && id.value === scopeID + '-s') forwarded = local
      else if (slotDepth && identifier(id, '_scopeId')) forwarded = 'slotScope'
      else if (
        slotDepth &&
        scopeID &&
        id.operator === '+' &&
        id.left.value === scopeID + '-s' &&
        identifier(id.right, '_scopeId')
      )
        forwarded = local + ' + slotScope'
      else throw new Error('Unsupported slot scope')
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

  const child = (node, scope, selected?, routeParams?) => {
    const [ref, props, slots, parent, slotted] = node.arguments
    const target = selected ?? children.get(ref.name)
    if (!target || !identifier(parent, '_parent') || (slotted && !(slotDepth && identifier(slotted, '_scopeId')))) {
      throw new Error('Expected a static component')
    }

    const ids = [scopeID && 'Owner: ' + quote(scopeID), slotted && 'Slotted: slotScope'].filter(Boolean)

    if (setup?.router.has(target)) {
      if (target === 'RouterView') {
        if (slots.type !== 'NullLiteral') throw new Error('RouterView slots are unsupported')
        emit('switch out.Route.Name {')
        for (const group of viewCases(setup.routes, setup.outlets)) {
          emit(`case ${group.names.map(quote).join(', ')}:`)
          child(node, scope, group.component, group.params)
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

    if (target === 'ClientOnly' && setup?.clientOnly) {
      // Its browser content has already been removed. Emit the fallback here
      // so unrelated Go packages never depend on an artificial component.
      const provided = slotTable(slots, scope, slotContract(target, models))
      const fallback = provided === 'nil' ? 'nil' : `${provided}.Get("fallback")`
      return emit(`out.Slot(${fallback}, "", nil)`)
    }

    if (setup?.vuetify.has(target)) {
      if (scopeID) throw new Error('Native Vuetify components require unscoped styles')
      // Vue emits _mergeProps(props, _attrs) even when the component
      // opted out of fallthrough. Only discard that implicit empty input.
      const explicit =
        setup.inheritAttrs === false &&
        calls(props, '_mergeProps') &&
        props.arguments.length === 2 &&
        identifier(props.arguments[1], '_attrs')
          ? props.arguments[0]
          : props
      const { variant, attrs } = vuetifyProps(target, explicit, slots, attributes(scope, models, imports))
      const provided = slotTable(slots, scope, slotContract(target, models))
      imports.add('vue-go-ssr/go/vuetify')
      return emit(`vuetify.${target}(out, ${quote(variant)}, ${attrs}, ${provided})`)
    }

    const { args, inherited } = inputs(props, scope, target, false, routeParams)
    const childComponent = resolve(target)
    if (!suspenseDepth && childComponent.needsSuspense) needsSuspense = true
    const provided = slotTable(slots, scope, childComponent.contract)
    const childSetup = components[target].setup
    const type = childSetup ? childSetup.props?.replace(/^\*/, '&') : target + 'Bindings'
    const input = type ? `, ${type}{${args.join(', ')}}` : ''
    emit(`render${target}With(out${input}, ${inherited}, ${provided}, ssr.Scope{${ids.join(', ')}})`)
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
        const component = name => child({ arguments: [null, props, slots, parent, slotted] }, local, name)
        const choice = setup?.selectors.get(target)
        if (choice) {
          choice.used = true
          emit(`if ${choice.code} {`)
          component(choice.yes)
          emit('} else {')
          component(choice.no)
          return emit('}')
        }

        if (setup?.children.has(target) || setup?.vuetify.has(target)) return component(target)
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
    const aliases: { code: string; type: string; used?: boolean }[] = []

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
      )
        throw new Error('Expected unique named v-for keys')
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
        const target = init.arguments[0].value
        const external =
          setup?.router.has(target) || setup?.vuetify.has(target) || (target === 'ClientOnly' && setup?.clientOnly)
        if (!external && (!Object.hasOwn(components, target) || (setup && !setup.children.has(target)))) {
          throw new Error(`Unknown component ${target}`)
        }
        children.set(id.name, target)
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
        } else throw new Error('Unsupported raw HTML output')
      } else throw new Error(`Unsupported SSR statement: ${node.expression?.callee?.name ?? node.type}`)
    }
  }

  const ctx = setup ? { members: setup.members } : { type: name + 'Bindings', code: 'ctx' }
  const scope = new Map([['_ctx', ctx]])

  try {
    statements(body, scope)
    if (needsSuspense && spec.exported)
      throw new Error('Wrap async setup in a <Suspense> ancestor before exporting the render root')
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const diagnostic = error as Error & { sourceLoc?: { start?: object } }
    diagnostic.sourceLoc = location(diagnostic.sourceLoc?.start ?? current?.loc?.start)
    throw error
  }
  if (setup?.capture) emit('})')
  emit('}')

  if (setup) {
    const locals = setup.locals.map(
      ({ binding, code, rhs, statement }) => statement ?? (binding.used ? `${code} := ${rhs}` : `_ = ${rhs}`),
    )
    if (setup.capture) locals.unshift(`out.Capture(${quote(spec.filename)}, func(${setup.capture} bool) {`)
    lines.splice(setupStart, 0, ...locals)
  }

  lines.splice(
    signature,
    0,
    `render${name}With(out${pass}, nil, ${contract.provide([])}, ssr.Scope{})`,
    '}',
    '',
    contract.declaration(),
    `func render${name}With(out *ssr.Buffer${input}, attrs ssr.Attrs, slots ${contract.type}, scopeIDs ssr.Scope) {`,
  )

  return { code: lines.join('\n'), contract, needsSuspense }
}

const lower = ({ records = {}, components = {}, modules = {}, pages }: Omit<CompileOptions, 'packageName'>) => {
  if (pages) {
    for (const name of Object.keys(pages.components)) {
      if (Object.hasOwn(components, name)) throw new Error(`Conflicting page component ${name}`)
    }

    components = { ...components, ...pages.components }
    modules = { ...modules, ...pages.modules }
  }
  const imports = new Set<string>()
  const models = new Map(Object.entries(records).map(([name, fields]) => ['*' + name, fields]))
  const { files, prepared } = prepareScripts(components, modules, models, imports, pages?.routes)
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
      component(name, spec, prepared, files.get(spec.filename).models, imports, resolve),
    )
    compiled.set(name, result)
    return result
  }

  for (const [name, spec] of Object.entries(prepared)) {
    files.get(spec.filename).renders.push(resolve(name).code)
  }

  return { files, imports }
}

// Keep the single-file API for standalone compiler consumers and parity fixtures.
export const compile = ({ packageName, ...options }: CompileOptions): string => {
  const { files, imports } = lower(options)
  const units = [...files.values()]
  const functions = units.flatMap(file => file.renders).join('\n\n')
  const definitions = units.flatMap(file => file.declarations).join('\n\n')

  // Standalone loaders may only use context and the transport. Ignore Go
  // string literals when looking for references to shared rendering helpers.
  if (functions || /\bssr\./.test(definitions.replace(/"(?:\\.|[^"\\])*"/g, ''))) {
    imports.add('vue-go-ssr/go/ssr')
  }

  const input = `${generatedBanner}
package ${packageName}

import (
${[...imports].map(name => quote(name)).join('\n')}
)

${definitions}

${functions}
`
  // Large component graphs can stall on stdin or exceed execFileSync's
  // stdout buffer. Format them in a private file and always clean it up.
  if (Buffer.byteLength(input) < 64 * 1024) return execFileSync('gofmt', { input, encoding: 'utf8' })
  const dir = mkdtempSync(join(tmpdir(), 'vue-go-format-'))
  try {
    const file = join(dir, 'views.go')
    writeFileSync(file, input)
    execFileSync('gofmt', ['-w', file])
    return readFileSync(file, 'utf8')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export const compileFiles = ({ packageName, importPath, ...options }: CompileOptions & { importPath: string }) => {
  const { files, imports } = lower(options)
  return splitFiles(packageName, importPath, files, imports)
}

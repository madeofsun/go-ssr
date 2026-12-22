import { extractIdentifiers, walk, walkIdentifiers } from 'vue/compiler-sfc'
import { camelize, capitalize } from '@vue/shared'
import { ElementTypes, NodeTypes } from '@vue/compiler-dom'
import { widgetImport, misplacedWidget } from './client-only.mjs'
import { failure } from './diagnostics.mjs'

const lifecycle = new Set([
  'onMounted', 'onBeforeMount', 'onUpdated', 'onBeforeUpdate',
  'onUnmounted', 'onBeforeUnmount', 'onActivated', 'onDeactivated',
])
const marked = name => name?.endsWith('$')

// Vue's walker understands local parameters, block declarations, property
// names and destructuring. Include type references for import partitioning.
function references(node) {
  const refs = new Map()
  walkIdentifiers(node, id => refs.set(id.name, id))
  walk(node, { enter(n) {
    if (n.type !== 'TSTypeReference' && n.type !== 'TSTypeQuery') return
    let id = n.typeName ?? n.exprName
    while (id.type === 'TSQualifiedName') id = id.left
    if (id.type === 'Identifier') refs.set(id.name, id)
  } })
  return refs
}

function templateUses(template, add, events, clientContent) {
  function inspect(exp, locals, browser) {
    if (!exp || exp.isStatic) return
    const names = exp.ast ? references(exp.ast).keys() : [exp.content.trim()]
    for (const name of names) if (!locals.has(name)) add(name, exp, browser)
  }
  function bind(exp, locals) {
    if (!exp) return
    if (exp.ast?.params) {
      for (const param of exp.ast.params) for (const id of extractIdentifiers(param)) locals.add(id.name)
    } else locals.add(exp.content.trim())
  }
  function visit(node, locals, browser) {
    const outer = locals
    if (node.type === NodeTypes.INTERPOLATION) return inspect(node.content, locals, browser)
    if (node.type !== NodeTypes.ELEMENT) return
    const loop = node.props.find(p => p.forParseResult)?.forParseResult
    const slot = node.props.find(p => p.type === NodeTypes.DIRECTIVE && p.name === 'slot')
    if (loop || slot) locals = new Set(locals)
    if (loop) {
      inspect(loop.source, locals, browser)
      for (const alias of [loop.value, loop.key, loop.index]) bind(alias, locals)
    }
    if (node.tagType === ElementTypes.COMPONENT) add(capitalize(camelize(node.tag)), node, browser)
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.DIRECTIVE || prop.forParseResult) continue
      inspect(prop.arg, locals, browser)
      if (prop.name === 'on' && prop.exp) {
        inspect(prop.exp, locals, true)
        if (!browser) events.push(prop)
      } else {
        // Vue evaluates v-if before introducing v-for aliases on the same node.
        inspect(prop.exp, ['if', 'else-if'].includes(prop.name) ? outer : locals, browser)
      }
    }
    bind(slot?.exp, locals)
    for (const child of node.children) visit(child, locals, browser || clientContent.has(child))
  }
  for (const node of template?.ast?.children ?? []) visit(node, new Set(), false)
}

// Erase complete statements and individual import specifiers without shifting
// offsets. The original source is still used for the browser and scoped CSS.
function projectImports(stmt, removed, source, erase) {
  const specs = stmt.specifiers
  if (removed.size === specs.length) return erase(stmt.start, stmt.end)
  const named = specs.filter(s => s.type === 'ImportSpecifier')
  if (removed.has(specs[0]) && specs[0].type === 'ImportDefaultSpecifier') {
    // Drop the default and its comma, preserving the opening brace or star.
    const gap = source.slice(specs[0].end, specs[1].start)
    const comma = gap.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, match => ' '.repeat(match.length)).indexOf(',')
    erase(specs[0].start, specs[0].end + comma + 1)
  }
  if (specs[0].type === 'ImportDefaultSpecifier' && !removed.has(specs[0]) && removed.size === specs.length - 1) {
    erase(specs[0].end, stmt.source.start, ' from ')
    return
  }
  for (let i = 0; i < named.length;) {
    if (!removed.has(named[i])) { i++; continue }
    const start = i
    while (i < named.length && removed.has(named[i])) i++
    if (i < named.length) erase(named[start].start, named[i].start)
    else erase(named[start - 1].end, named[i - 1].end)
  }
}

// A nested await, e.g. (await read()).title, also makes setup asynchronous.
// Awaiting inside an event or lifecycle callback does not change setup.
function checkInitializer(init) {
  walk(init, { enter(node) {
    if (['FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod'].includes(node.type)) {
      this.skip()
    } else if (node.type === 'AwaitExpression') {
      throw failure(node, 'A browser-only declaration cannot suspend shared setup.', 'Await inside a browser event or onMounted callback.')
    }
  } })
}

// A trailing $ asserts browser ownership. Also infer helpers exclusively
// reachable from events or mounted hooks. An eager unmarked initializer is
// always shared, even when only a click handler reads its result.
export function projectBrowser(source, program, template, { setup, emits, forGo, clientContent }) {
  const bindings = new Map(), browser = new Set(), events = []
  const sharedRoots = [], clientRoots = []
  const hooks = new Set()
  const edits = []
  function erase(start, end, replacement = '') {
    edits.push({ start, end, replacement })
  }
  function add(name, node, client, via = 'template') {
    const roots = client ? clientRoots : sharedRoots
    roots.push({ name, node, via })
  }
  function register(name, stmt, deps, options = {}) {
    bindings.set(name, { stmt, deps, ...options })
    if (marked(name) || options.client) add(name, stmt, true, 'browser')
    else if (options.eager) add(name, stmt, false, 'setup')
  }
  for (const stmt of program.body) {
    if (stmt.type === 'ImportDeclaration') {
      const widget = setup && widgetImport(stmt.source.value)
      if (widget && (stmt.importKind === 'type' || stmt.specifiers.length !== 1 ||
          stmt.specifiers[0].type !== 'ImportDefaultSpecifier')) {
        throw misplacedWidget(stmt, stmt.source.value)
      }
      for (const spec of stmt.specifiers) {
        const name = spec.local.name
        const symbol = spec.imported?.name ?? spec.imported?.value
        if (setup && stmt.source.value === 'vue' && lifecycle.has(symbol)) hooks.add(name)
        register(name, stmt, new Map(), { spec, widget, client: marked(symbol) })
      }
      continue
    }
    const exported = stmt.type === 'ExportNamedDeclaration'
    const decl = exported ? stmt.declaration : stmt
    const vars = decl?.type === 'VariableDeclaration' ? decl.declarations : []
    const variable = vars.length === 1 ? vars[0] : undefined
    const id = variable?.id ?? decl?.id
    if (id?.type !== 'Identifier' && vars.some(v => extractIdentifiers(v.id).some(id => marked(id.name)))) {
      throw failure(decl, 'Declare each top-level browser-only variable separately with a single name.')
    }
    const init = variable?.init
    const deps = references(stmt)
    if (id?.type === 'Identifier') {
      const emit = stmt === emits
      if (marked(id.name) && init) checkInitializer(init)
      if (setup && marked(id.name) && init?.type === 'CallExpression' &&
          ['defineProps', 'defineOptions', 'defineExpose', 'defineModel', 'defineSlots', 'withDefaults'].includes(init.callee.name)) {
        throw failure(id, 'Vue component contracts cannot be browser-only')
      }
      // Vue resolves the event names from the TS contract. The native
      // renderer never needs those types or the returned emit function.
      if (emit && !forGo) {
        for (const [name, node] of deps) add(name, node, false, 'defineEmits')
      }
      const lazy = decl.type === 'FunctionDeclaration' || decl.type.startsWith('TS') ||
        init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression'
      register(id.name, stmt, deps, { emit, eager: exported || !lazy })
    } else {
      const call = stmt.expression
      const client = setup && call?.type === 'CallExpression' && hooks.has(call.callee.name)
      if (client) {
        browser.add(stmt)
        erase(stmt.start, stmt.end)
      }
      for (const [name, node] of deps) add(name, node, client, client ? 'lifecycle' : 'setup')
    }
  }

  for (const child of clientContent) erase(child.loc.start.offset, child.loc.end.offset)
  templateUses(template, add, events, clientContent)
  const reachable = new Set(), paths = new Map()
  function trace(roots, client) {
    const queue = roots.map(({ name, node, via }) => ({ name, node, path: [via, name] }))
    for (const { name, node, path } of queue) {
      const binding = bindings.get(name)
      // A browser event or a $ helper is not a ClientOnly slot. Check
      // every reference, even if a valid tag already reached this import.
      if (binding?.widget && !(client && node?.type === NodeTypes.ELEMENT)) {
        throw misplacedWidget(node ?? binding.spec, name)
      }
      if (!binding || (client ? reachable.has(name) : paths.has(name))) continue
      if (!client && (marked(name) || binding.client)) {
        throw failure(node, 'Browser-only binding ' + name + ' is reachable during SSR via ' + path.join(' → '),
          'Use it in an event or browser lifecycle hook. Keep the initial render independent of browser state.')
      }
      if (client) reachable.add(name)
      else paths.set(name, path)
      for (const [dep, ref] of binding.deps) queue.push({ name: dep, node: ref, path: [...path, dep] })
    }
  }
  trace(clientRoots, true)
  trace(sharedRoots.filter(root => root.via === 'template'), false)
  trace(sharedRoots.filter(root => root.via !== 'template'), false)
  // Unused declarations still undergo normal native validation.
  trace([...bindings.keys()].filter(name => !reachable.has(name) && !paths.has(name))
    .map(name => ({ name, via: 'shared' })), false)

  const removed = new Map()
  for (const name of reachable) {
    if (paths.has(name)) continue
    const { stmt, spec, emit } = bindings.get(name)
    if (spec) {
      if (!removed.has(stmt)) removed.set(stmt, new Set())
      removed.get(stmt).add(spec)
    } else {
      // Preserve Vue's emitted event contract on the server.
      erase(stmt.start, emit && !forGo ? stmt.declarations[0].init.start : stmt.end)
      browser.add(stmt)
    }
  }
  for (const [stmt, specs] of removed) {
    projectImports(stmt, specs, source, erase)
    if (specs.size === stmt.specifiers.length) browser.add(stmt)
  }
  for (const prop of events) {
    // Preserve the listener shape for Vue's SSR transform. Never evaluate
    // browser expressions passed as component listeners on the server.
    const { start, end } = (prop.arg ? prop.exp : prop).loc
    erase(start.offset, end.offset, prop.arg ? '0' : '')
  }
  let projected = '', offset = 0
  for (const { start, end, replacement } of edits.sort((a, b) => a.start - b.start)) {
    const gap = source.slice(start, end).replace(/[^\r\n]/g, ' ')
    projected += source.slice(offset, start) + replacement + gap.slice(replacement.length)
    offset = end
  }
  return { source: projected + source.slice(offset), browser, paths }
}

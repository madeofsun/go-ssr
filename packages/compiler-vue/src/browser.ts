import { failure } from '@go-ssr/compiler/core'
import { extractIdentifiers, walk, walkIdentifiers } from 'vue/compiler-sfc'
import { camelize, capitalize } from '@vue/shared'
import { ElementTypes, NodeTypes } from '@vue/compiler-dom'
import { checkBinding, clientMacro, widgetImport, misplacedWidget } from './client-only.js'
import { asyncComponentImport } from './async-component.js'

const navigationHooks = new Set(['onBeforeRouteLeave', 'onBeforeRouteUpdate'])
const lifecycle = new Set([
  'onMounted',
  'onBeforeMount',
  'onUpdated',
  'onBeforeUpdate',
  'onUnmounted',
  'onBeforeUnmount',
  'onActivated',
  'onDeactivated',
])
const contracts = new Set([
  'defineProps',
  'defineOptions',
  'defineExpose',
  'defineModel',
  'defineSlots',
  'withDefaults',
])
const browserGlobals = new Set(['window', 'document', 'localStorage', 'sessionStorage'])

// Vue's walker understands local parameters, block declarations, property
// names and destructuring. Include type references for import partitioning.
const references = (node, exclude?) => {
  const refs = new Map()

  const add = id => {
    if (!exclude?.some(n => id.start >= n.start && id.end <= n.end)) refs.set(id.name, id)
  }

  walkIdentifiers(node, add)
  walk(node, {
    enter(n) {
      if (n.type !== 'TSTypeReference' && n.type !== 'TSTypeQuery') return
      let id = n.typeName ?? n.exprName
      while (id.type === 'TSQualifiedName') id = id.left
      if (id.type === 'Identifier') add(id)
    },
  })
  return refs
}

const templateUses = (template, add, events, clientContent) => {
  const inspect = (exp, locals, browser) => {
    if (!exp || exp.isStatic) return
    const names = exp.ast ? references(exp.ast).keys() : [exp.content.trim()]
    for (const name of names) {
      if (!locals.has(name)) add(name, exp, browser)
    }
  }

  const bind = (exp, locals) => {
    if (!exp) return
    if (exp.ast?.params) {
      for (const param of exp.ast.params) {
        for (const id of extractIdentifiers(param)) locals.add(id.name)
      }
    } else {
      locals.add(exp.content.trim())
    }
  }

  const visit = (node, locals, browser) => {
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
const projectImports = (stmt, removed, source, erase) => {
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
    if (!removed.has(named[i])) {
      i++
      continue
    }

    const start = i
    while (i < named.length && removed.has(named[i])) i++
    if (i < named.length) {
      erase(named[start].start, named[i].start)
    } else {
      erase(named[start - 1].end, named[i - 1].end)
    }
  }
}

// A nested await, e.g. (await read()).title, also makes setup asynchronous.
// Awaiting inside an event or lifecycle callback does not change setup.
const checkInitializer = init => {
  walk(init, {
    enter(node) {
      if (['FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod'].includes(node.type)) {
        this.skip()
      } else if (node.type === 'AwaitExpression') {
        throw failure(
          node,
          'A browser-only declaration cannot suspend shared setup.',
          'Await inside a browser event or onMounted callback.',
        )
      }
    },
  })
}

// Keep offsets stable for Vue's script transform, loader edits and diagnostics.
const applyEdits = (source, edits) => {
  let projected = ''
  let offset = 0
  for (const { start, end, replacement } of edits.sort((a, b) => a.start - b.start)) {
    const gap = source.slice(start, end).replace(/[^\r\n]/g, ' ')
    projected += source.slice(offset, start) + replacement + gap.slice(replacement.length)
    offset = end
  }

  return projected + source.slice(offset)
}

type Edit = {
  start: number
  end: number
  replacement: string
}

type Root = {
  name: string
  node: object
  via: string
}

type BindingOptions = {
  client?: boolean
  eager?: boolean
  spec?: object
  widget?: boolean
  init?: object
  emit?: boolean
}

// Functions declare their execution boundary. Local data and imports follow
// all of their consumers. Any shared use keeps the binding in the SSR graph.
export const projectBrowser = (source, program, template, { setup, emits, forGo, clientContent, store }) => {
  const bindings = new Map()
  const browser = new Set()
  const events: import('@vue/compiler-dom').DirectiveNode[] = []
  const sharedRoots: Root[] = []
  const clientRoots: Root[] = []
  const hooks = new Set()
  const edits: Edit[] = []
  const clientEdits: Edit[] = []
  const macros = new Set()
  const widgetSources = new Set()
  const sharedComponents = new Map<string, string>()
  const asyncAPIs = new Set()
  if (setup) {
    for (const stmt of program.body) {
      if (stmt.type !== 'ImportDeclaration' || stmt.source.value !== 'vue' || stmt.importKind === 'type') continue
      for (const spec of stmt.specifiers) {
        if (spec.imported?.name === 'defineAsyncComponent' && spec.importKind !== 'type') {
          asyncAPIs.add(spec.local.name)
        }
      }
    }
  }

  const unwrap = call => {
    macros.add(call.callee)
    const [fn] = call.arguments
    // Keep the callback parenthesized without retaining a trailing comma.
    // Preserve positions for later setup and async loader transformations.
    clientEdits.push(
      { start: call.start, end: fn.start, replacement: '(' },
      { start: fn.end, end: call.end, replacement: ')' },
    )
  }

  const erase = (start, end, replacement = '') => {
    edits.push({ start, end, replacement })
  }

  const add = (name, node, client, via = 'template') => {
    const roots = client ? clientRoots : sharedRoots
    roots.push({ name, node, via })
  }

  const isContract = init => {
    return setup && init?.type === 'CallExpression' && contracts.has(init.callee.name)
  }

  const register = (name, stmt, deps, options: BindingOptions = {}) => {
    bindings.set(name, { stmt, deps, ...options })
    if (options.client) {
      add(name, stmt, true, 'browser')
    } else if (options.eager) {
      add(name, stmt, false, 'setup')
    }
  }

  // Treat store actions like event handlers. Exclude their dependencies
  // from the shared declaration, retaining the original AST for diagnostics.
  const actions = store && [...store.actions.keys()]
  if (actions?.length) {
    const names = new Set([...store.actions.values()].map(action => action.name))
    const shared = [...store.refs.values(), ...store.getters.values()]

    for (const expr of shared) {
      walkIdentifiers(expr, id => {
        if (names.has(id.name)) {
          throw failure(
            id,
            `Browser-only action ${id.name} is reachable during SSR.`,
            'Call it from a browser event or another browser action.',
          )
        }
      })
    }

    for (const action of actions) {
      unwrap(store.actions.get(action).macro)
      for (const [name, node] of references(action)) add(name, node, true, 'actions')
      erase(action.start, action.end)
    }

    const result = store.result
    const kept = result.properties.filter(p => !names.has(p.key.name)).map(p => p.key.name)
    erase(result.start + 1, result.end - 1, kept.join(','))
  }

  for (const stmt of program.body) {
    if (stmt.type === 'ImportDeclaration') {
      const widget = setup && widgetImport(stmt.source.value)
      if (
        widget &&
        (stmt.importKind === 'type' ||
          stmt.specifiers.length !== 1 ||
          stmt.specifiers[0].type !== 'ImportDefaultSpecifier')
      ) {
        throw misplacedWidget(stmt, stmt.source.value)
      }

      for (const spec of stmt.specifiers) {
        const name = spec.local.name
        const symbol = spec.imported?.name ?? spec.imported?.value
        if (
          setup &&
          ((stmt.source.value === 'vue' && lifecycle.has(symbol)) ||
            (stmt.source.value === 'vue-router' && navigationHooks.has(symbol)))
        ) {
          hooks.add(name)
        }

        checkBinding(spec.local)
        register(name, stmt, new Map(), { spec, widget })
      }
      continue
    }

    const exported = stmt.type === 'ExportNamedDeclaration'
    const decl = exported ? stmt.declaration : stmt
    const vars = decl?.type === 'VariableDeclaration' ? decl.declarations : []
    const variable = vars.length === 1 ? vars[0] : undefined
    const id = variable?.id ?? decl?.id
    const init = variable?.init
    const deps = references(stmt, actions)
    let widget = false
    if (init?.type === 'CallExpression' && init.callee.type === 'Identifier' && asyncAPIs.has(init.callee.name)) {
      if (decl.kind !== 'const' || id.type !== 'Identifier') {
        throw failure(stmt, 'Declare an async component in a separate const binding')
      }
      const imported = asyncComponentImport(init)
      widget = widgetImport(imported.value)
      if (widget) {
        widgetSources.add(imported)
      } else {
        sharedComponents.set(id.name, imported.value)
      }
    }

    // Destructuring evaluates one initializer. Keep or remove the entire
    // declaration together even when different consumers read different keys.
    if (vars.length && id?.type !== 'Identifier') {
      const ids = vars.flatMap(v => extractIdentifiers(v.id))
      if (ids.length) {
        const eager =
          exported ||
          vars.some(v => isContract(v.init) || ['ArrowFunctionExpression', 'FunctionExpression'].includes(v.init?.type))
        for (const local of ids) {
          checkBinding(local)
          deps.set(local.name, local)
          register(local.name, stmt, deps, { init: decl, eager })
        }
        continue
      }
    }

    if (id?.type === 'Identifier') {
      checkBinding(id)
      const emit = stmt === emits
      const fn =
        decl.type === 'FunctionDeclaration' ||
        init?.type === 'ArrowFunctionExpression' ||
        init?.type === 'FunctionExpression'
      const macro = clientMacro(decl)
      if (macro) unwrap(macro)

      // Vue resolves the event names from the TS contract. The native
      // renderer never needs those types or the returned emit function.
      if (emit && !forGo) {
        for (const [name, node] of deps) add(name, node, false, 'defineEmits')
      }
      register(id.name, stmt, deps, {
        emit,
        init,
        widget,
        client: emit || !!macro,
        eager: exported || fn || isContract(init),
      })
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
  const reachable = new Set()
  const paths = new Map()

  const trace = (roots, client) => {
    const queue = roots.map(({ name, node, via }) => ({ name, node, path: [via, name] }))
    for (const { name, node, path } of queue) {
      const binding = bindings.get(name)
      // A browser event or handler cannot authorize a widget. Check
      // every reference, even if a valid tag already reached this import.
      if (binding?.widget && !(client && node?.type === NodeTypes.ELEMENT)) {
        throw misplacedWidget(node ?? binding.stmt, name)
      }

      if (!binding && !client && browserGlobals.has(name)) {
        throw failure(
          node,
          'Browser global ' + name + ' is reachable during SSR via ' + path.join(' → '),
          'Read it inside $clientOnly(() => { ... }), an event or a browser lifecycle hook.',
        )
      }
      if (!binding || (client ? reachable.has(name) : paths.has(name))) continue
      if (!client && binding.client) {
        throw failure(
          node,
          'Browser-only binding ' + name + ' is reachable during SSR via ' + path.join(' → '),
          'Use it in an event or browser lifecycle hook. Keep the initial render independent of browser state.',
        )
      }
      if (client) {
        reachable.add(name)
      } else {
        paths.set(name, path)
      }

      for (const [dep, ref] of binding.deps) queue.push({ name: dep, node: ref, path: [...path, dep] })
    }
  }

  trace(clientRoots, true)
  trace(
    sharedRoots.filter(root => root.via === 'template'),
    false,
  )
  trace(
    sharedRoots.filter(root => root.via !== 'template'),
    false,
  )
  for (const [name, source] of sharedComponents) {
    if (!paths.has(name)) continue
    const { start, end } = bindings.get(name).stmt
    const replacement = `import ${name} from ${JSON.stringify(source)};`
    clientEdits.push({ start, end, replacement })
    if (!forGo) erase(start, end, replacement)
  }

  // Unused declarations still undergo normal native validation.
  trace(
    [...bindings.keys()]
      .filter(name => !reachable.has(name) && !paths.has(name))
      .map(name => ({ name, via: 'shared' })),
    false,
  )

  const removed = new Map()
  for (const name of reachable) {
    if (paths.has(name)) continue
    const { stmt, spec, emit, init } = bindings.get(name)
    if (browser.has(stmt)) continue
    if (init) checkInitializer(init)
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
    const { start, end } = (prop.arg ? prop.exp! : prop).loc
    erase(start.offset, end.offset, prop.arg ? '0' : '')
  }

  return {
    source: applyEdits(source, edits),
    clientSource: applyEdits(source, clientEdits),
    macros,
    widgetSources,
    browser,
    paths,
  }
}

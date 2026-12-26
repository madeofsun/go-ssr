import { asyncModule } from '@go-ssr/compiler/core'
import { MagicString } from 'vue/compiler-sfc'

export type TransformResult = {
  code: string
  map: ReturnType<MagicString['generateMap']>
}

// Only edit nodes accepted by the same pass that generates the Go function.
// Keep the original TS bodies and source offsets for Vite's TS transform.
export const loaderEdits = (source, filename) => {
  const js = new MagicString(source)
  let prefix = '__vueGo'
  while (source.includes(prefix)) prefix += '_'
  const ctx = prefix + 'Context'
  const bind = prefix + 'Bind'
  const routine = prefix + 'Routine'

  return {
    query(call, contract) {
      const [path] = call.arguments
      js.overwrite(
        path.extra?.parenStart ?? path.start,
        call.end - 1,
        JSON.stringify(path.value) + ', ' + JSON.stringify(contract),
      )
    },
    loader(decl, fn, name) {
      const args = [ctx, ...fn.params.map(p => p.name)].join(', ')
      const block = fn.body.type === 'BlockStatement'
      js.overwrite(decl.start, fn.body.start, `const ${name} = ${bind}(async (${args}) => ${block ? '' : '('}`)
      const end = block ? ');' : '));'
      if (fn.body.end === decl.end) {
        js.appendLeft(decl.end, end)
      } else {
        js.overwrite(fn.body.end, decl.end, end)
      }
    },
    middleware(fn) {
      const args = [ctx, ...fn.params.map(p => p.name)].join(', ')
      js.overwrite(fn.start, fn.body.extra?.parenStart ?? fn.body.start, `async (${args}) => `)
    },
    store(call) {
      js.appendLeft(call.end - 1, ctx + '.app.pinia')
    },
    initialize(fn) {
      const args = [...fn.params.map(p => p.name), `${ctx} = ${routine}.createContext()`]
      js.overwrite(fn.start, fn.body.start, `async function initialize(${args.join(', ')}) `)
    },
    initializeCall(call) {
      const comma = call.extra?.trailingComma
      js.appendLeft(comma ?? call.end - 1, (call.arguments.length ? ', ' : '') + ctx)
    },
    call(node) {
      const fn = node.callee
      js.overwrite(fn.start, fn.end, routine + '.run')
      // Insert inside the call parentheses, including for a zero-argument call.
      const first = node.arguments[0]
      js.appendLeft(first?.extra?.parenStart ?? first?.start ?? node.end - 1, `${ctx}, ${fn.name}${first ? ', ' : ''}`)
    },
    operation(call) {
      const [first] = call.arguments
      js.overwrite(call.callee.start, call.callee.end, routine + '.' + call.callee.property.name)
      js.appendLeft(first.extra?.parenStart ?? first.start, ctx + ', ')
    },
    task(fn) {
      js.overwrite(fn.start, fn.body.extra?.parenStart ?? fn.body.start, `async (${ctx}) => `)
    },
    context(node) {
      js.overwrite(node.start, node.end, ctx)
    },
    result(): TransformResult | undefined {
      if (!js.hasChanged()) return
      js.prepend(`import { bindLoader as ${bind}, Routine as ${routine} } from '${asyncModule}'\n`)
      return { code: js.toString(), map: js.generateMap({ source: filename, hires: true, includeContent: true }) }
    },
  }
}

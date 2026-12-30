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
  const finish = prefix + 'Finish'
  const bind = prefix + 'Bind'
  const routine = prefix + 'Routine'
  const operation = prefix + 'CacheOperation'
  const queryLoader = prefix + 'QueryLoader'
  let cacheOperation = false
  let sharedQuery = false
  const serviceReads = new Set<number>()

  return {
    endpoint(call, contract, method) {
      const [path] = call.arguments
      js.overwrite(
        path.extra?.parenStart ?? path.start,
        call.end - 1,
        [JSON.stringify(path.value), ...(method ? [JSON.stringify({ method })] : []), JSON.stringify(contract)].join(
          ', ',
        ),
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
    routeHook(fn) {
      const args = [ctx, ...fn.params.map(p => p.name)].join(', ')
      js.overwrite(fn.start, fn.body.extra?.parenStart ?? fn.body.start, `async (${args}) => `)
    },
    queryLoader(fn, call, options) {
      sharedQuery = true
      js.appendRight(options.start + 1, 'ssrCatchError: true, ')
      const arg = call.arguments[0]
      js.overwrite(
        fn.start,
        arg?.extra?.parenStart ?? arg?.start ?? call.end - 1,
        `({ signal: ${prefix}Signal }) => ${queryLoader}(${prefix}Signal, ${call.callee.name}${arg ? ', ' : ''}`,
      )
    },
    nestedQuery(fn, call) {
      sharedQuery = true
      js.overwrite(fn.start, fn.body.extra?.parenStart ?? fn.body.start, `async ({signal: ${prefix}Signal}) => `)
      js.overwrite(
        call.start,
        call.arguments[0]?.extra?.parenStart ?? call.arguments[0]?.start ?? call.end - 1,
        `${queryLoader}(${prefix}Signal, ${call.callee.name}${call.arguments.length ? ', ' : ''}`,
      )
    },
    cacheOperation(call) {
      cacheOperation = true
      const { object, property } = call.callee
      const arg = call.arguments[0]
      js.overwrite(
        call.start,
        arg.extra?.parenStart ?? arg.start,
        `${operation}(${ctx}, ${object.name}, '${property.name}', `,
      )
    },
    bindPinia(call) {
      js.appendLeft(call.end - 1, ctx + '.app.pinia')
    },
    injectedCall(node) {
      let root = node.callee
      while (root.type === 'MemberExpression') root = root.object
      js.overwrite(root.start, root.end, ctx + '.app.injections')
    },
    loaderService(node) {
      if (serviceReads.has(node.start)) return
      serviceReads.add(node.start)
      if (node.type === 'Identifier') {
        js.overwrite(node.start, node.end, ctx + '.app.injections')
        return
      }

      // Vue's injection context only lives for the synchronous helper call.
      js.prependRight(node.start, ctx + '.app.runWithContext(() => ')
      js.appendLeft(node.end, ')')
    },
    call(node) {
      const fn = node.callee
      js.overwrite(fn.start, fn.end, routine + '.run')
      // Insert inside the call parentheses, including for a zero-argument call.
      const first = node.arguments[0]
      js.appendLeft(first?.extra?.parenStart ?? first?.start ?? node.end - 1, `${ctx}, ${fn.name}${first ? ', ' : ''}`)
    },
    operation(call, direct = false) {
      const [first] = call.arguments
      js.overwrite(call.callee.start, call.callee.end, routine + '.' + call.callee.property.name)
      js.appendLeft(first.extra?.parenStart ?? first.start, ctx + (direct ? ', () => ' : ', '))
    },
    catchBlock(body) {
      js.appendLeft(body.start + 1, ctx + '.throwIfCancelled();')
    },
    task(fn, method) {
      const start = fn.body.extra?.parenStart ?? fn.body.start
      if (method !== 'withTimeout') {
        js.overwrite(fn.start, start, `async (${ctx}) => `)
        return
      }

      // End the deadline after user cleanup, before another task can block
      // the microtask that resumes the caller of withTimeout.
      const block = fn.body.type === 'BlockStatement'
      js.overwrite(fn.start, start, `async (${ctx}, ${finish}) => { try ${block ? '' : '{ return ('}`)
      js.appendLeft(fn.end, `${block ? '' : ') }'} finally { ${finish}() } }`)
    },
    context(node) {
      js.overwrite(node.start, node.end, ctx)
    },
    result(): TransformResult | undefined {
      if (!js.hasChanged()) return
      if (cacheOperation) js.prepend(`import { runCacheOperation as ${operation} } from '${asyncModule}'\n`)
      if (sharedQuery) js.prepend(`import { runQueryLoader as ${queryLoader} } from '${asyncModule}'\n`)
      js.prepend(`import { bindLoader as ${bind}, Routine as ${routine} } from '${asyncModule}'\n`)
      return { code: js.toString(), map: js.generateMap({ source: filename, hires: true, includeContent: true }) }
    },
  }
}

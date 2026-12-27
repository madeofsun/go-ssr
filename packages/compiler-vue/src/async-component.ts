import { failure } from '@go-ssr/compiler/core'

const importSource = body => {
  if (body.type === 'ImportExpression' && !body.options) return body.source
  if (body.type === 'CallExpression' && body.callee.type === 'Import' && body.arguments.length === 1) {
    return body.arguments[0]
  }
}

export const asyncComponentImport = call => {
  const [loader] = call.arguments
  const validLoader =
    call.arguments.length === 1 && loader.type === 'ArrowFunctionExpression' && !loader.async && !loader.params.length
  const imported = validLoader && importSource(loader.body)

  if (imported?.type !== 'StringLiteral' || !/^\.{1,2}\/[^?#]+\.vue$/.test(imported.value)) {
    throw failure(call, "Use defineAsyncComponent(() => import('./Component.vue')) with a relative Vue file")
  }

  return imported
}

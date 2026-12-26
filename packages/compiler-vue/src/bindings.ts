import { failure, member, sourceFile as sharedFile, type ModelTable, type SourceFile } from '@go-ssr/compiler/core'

export const storeMember = (store, key, node) => {
  const value = store.store.get(key)
  if (!value) throw failure(node, `Unknown Pinia state or getter ${key}. Actions are browser-only.`)
  store.used = true
  return member(store, key, value.type, store.code + '.' + value.path)
}

const readBinding = (binding, node) => {
  if (binding.ref) throw new Error(`Read ${node.name}.value in setup`)
  if (binding.type === 'capturedStore') {
    throw failure(node, 'Read Pinia before starting a concurrent task and capture the data instead.')
  }
  if (
    ['queryCache', 'queryEntry', 'queryOptions', 'queryFactory', 'useQueryCache', 'defineQueryOptions'].includes(
      binding.type,
    )
  ) {
    throw failure(node, 'Use Colada bindings only in a direct query or cache operation.')
  }
  if (binding.store) throw failure(node, 'Read a named Pinia state field or getter. A store is not a data record.')
  if (binding.type === 'storeFactory') throw failure(node, 'Call the Pinia store factory directly in setup.')
  binding.used = true
}

const bindings = {
  readBinding,
  resolveMember(node, key, scope) {
    if (
      node.object.type === 'MemberExpression' &&
      !node.object.computed &&
      node.object.object.name === '_ctx' &&
      node.object.property.name === '$slots'
    ) {
      return { type: 'bool', code: `slots.Has(${JSON.stringify(key)})` }
    }

    const local = node.object.type === 'Identifier' && scope.get(node.object.name)
    const ownerStore =
      local ||
      (node.object.type === 'MemberExpression' &&
        !node.object.computed &&
        node.object.object.name === '_ctx' &&
        scope.get('_ctx')?.members?.get(node.object.property.name))
    if (ownerStore?.store) return storeMember(ownerStore, key, node)
    if (local?.ref && key === 'value') {
      local.ref.used = true
      return local.ref
    }

    if (local?.members) {
      const member = local.members.get(key)
      if (!member) throw new Error(`Unknown template binding ${key}`)
      readBinding(member, node)
      return member
    }
  },
  property(owner, key) {
    const { type, code } = owner
    if (type === 'router.Values') {
      return member(owner, key, 'string|undefined', `${code}.Get(${JSON.stringify(key)})`)
    }
  },
  callable(fn, scope) {
    return (
      fn.type === 'MemberExpression' &&
      fn.object.name === '_ctx' &&
      scope.get('_ctx')?.members?.get(fn.property.name)?.type === 'function'
    )
  },
}

type VueSourceFile = SourceFile & { models: { bindings: typeof bindings } }

export const sourceFile = (records: ModelTable): VueSourceFile => {
  const unit = sharedFile(records)
  return { ...unit, models: { ...unit.models, bindings } }
}

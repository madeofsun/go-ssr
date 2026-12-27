import {
  expect,
  failure,
  member,
  sourceFile as sharedFile,
  type ModelTable,
  type SourceFile,
} from '@go-ssr/compiler/core'
import type { ServiceType } from './plugins.js'

export const serviceBinding = (services: ReadonlyMap<string, ServiceType>, key: string, node) => {
  if (!services.has(key)) throw failure(node, `Unknown shared plugin service ${key}`)
  let type = services.get(key)
  const seen = new Set([key])
  while (typeof type === 'object') {
    if (seen.has(type.from)) throw failure(node, `Circular plugin service ${key}`)
    seen.add(type.from)
    type = services.get(type.from)
  }
  if (!type) throw failure(node, `Shared components require a scalar plugin service: ${key}`)
  return { type, code: `ssr.PluginValue[${type}](out, ${JSON.stringify(key)})` }
}

export const storeMember = (store, key, node) => {
  const value = store.store.get(key)
  if (!value) throw failure(node, `Unknown Pinia state or getter ${key}. Actions are browser-only.`)
  store.used = true
  return member(store, key, value.type, store.code + '.' + value.path)
}

const readBinding = (binding, node) => {
  if (binding.type === 'usePluginServices') throw failure(node, 'Call usePluginServices directly in setup')
  if (binding.type === 'pluginServices') throw failure(node, 'Read a named plugin service')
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
    if (node.object.type === 'CallExpression' && node.object.callee.type === 'Identifier') {
      const api = scope.get(node.object.callee.name)
      if (api?.type === 'usePluginServices') {
        if (node.object.arguments.length) throw failure(node, 'Call usePluginServices without arguments')
        return serviceBinding(api.services, key, node)
      }
    }

    const owner =
      local ||
      (node.object.type === 'MemberExpression' &&
        !node.object.computed &&
        node.object.object.name === '_ctx' &&
        scope.get('_ctx')?.members?.get(node.object.property.name))
    if (owner?.type === 'pluginServices') return serviceBinding(owner.services, key, node)
    if (owner?.store) return storeMember(owner, key, node)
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
    if (type === '*router.LoaderLocation') {
      const fields = { name: 'Name', path: 'Path', fullPath: 'FullPath', params: 'Params', query: 'Query' }
      if (!Object.hasOwn(fields, key)) throw new Error(`Unknown route field ${key}`)
      const value = key === 'params' || key === 'query' ? 'router.LoaderValues' : 'string'
      return member(owner, key, value, `${code}.${fields[key]}()`)
    }
    if (type === 'router.Values' || type === 'router.LoaderValues') {
      return member(owner, key, 'string|undefined', `${code}.Get(${JSON.stringify(key)})`)
    }
  },
  computedProperty(owner, key, evaluate) {
    if (owner.type !== 'router.LoaderValues') return
    if (key.type === 'StringLiteral') return bindings.property(owner, key.value)
    const index = expect(evaluate(key, 'string'), 'string')
    return { type: 'string|undefined', code: `${owner.code}.GetDynamic(${index})` }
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

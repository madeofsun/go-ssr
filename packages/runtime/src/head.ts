import {
  getCurrentInstance,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  toValue,
  useSSRContext,
  watchEffect,
  type App,
  type ComponentInternalInstance,
} from 'vue'

type Meta = { content: string } & ({ name: string } | { property: string })
type Link = {
  rel: string
  href: string
}

export type Head = {
  title?: string
  meta?: readonly Meta[]
  link?: readonly Link[]
}

// Vue creates sibling instances in order, but their setup and descendants
// can finish in either order. Compare from the first differing ancestor.
const treePosition = (instance: ComponentInternalInstance) => {
  const path = [instance.uid]
  for (let parent = instance.parent; parent; parent = parent.parent) path.push(parent.uid)
  return path.reverse()
}

const comparePositions = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return a.length - b.length
}

class Registry {
  readonly active = new Map<number[], Head>()

  constructor(readonly defaultTitle = '') {}

  *[Symbol.iterator]() {
    for (const position of [...this.active.keys()].sort(comparePositions)) {
      yield this.active.get(position)!
    }
  }
}

const registries = new WeakMap<App, Registry>()

export const resolveHead = (entries: Iterable<Head>) => {
  let title: string | undefined
  const meta = new Map<string, Meta>()
  const link = new Map<string, Link>()
  for (const entry of entries) {
    if (entry.title !== undefined) title = entry.title
    for (const item of entry.meta ?? []) {
      meta.set('property' in item ? 'property:' + item.property : 'name:' + item.name, item)
    }
    for (const item of entry.link ?? []) {
      link.set(item.rel === 'canonical' ? item.rel : item.rel + ':' + item.href, item)
    }
  }
  return { title, meta: [...meta.values()], link: [...link.values()] }
}

const update = (registry: Registry) => {
  const { title, meta, link } = resolveHead(registry)
  document.title = title ?? registry.defaultTitle
  for (const tag of document.head.querySelectorAll('meta[data-go-ssr],link[data-go-ssr]')) tag.remove()
  for (const item of meta) {
    const tag = document.createElement('meta')
    tag.setAttribute('data-go-ssr', '')
    if ('property' in item) tag.setAttribute('property', item.property)
    else tag.name = item.name
    tag.content = item.content
    document.head.append(tag)
  }
  for (const item of link) {
    const tag = document.createElement('link')
    tag.setAttribute('data-go-ssr', '')
    tag.rel = item.rel
    tag.href = item.href
    document.head.append(tag)
  }
}

export const useHead = (head: Head | (() => Head)) => {
  const instance = getCurrentInstance()
  if (!instance) throw new Error('Call useHead during component setup')
  const position = treePosition(instance)
  if (typeof document === 'undefined') {
    const context = useSSRContext()!
    context.goSSRHead ??= new Registry()
    context.goSSRHead.active.set(position, toValue(head))
    return
  }

  const app = instance.appContext.app
  let registry = registries.get(app)
  if (!registry) {
    registry = new Registry(document.head.querySelector('title')?.getAttribute('data-go-ssr-default') ?? document.title)
    registries.set(app, registry)
  }

  let contribution: Head
  const activate = () => {
    registry.active.set(position, contribution)
    update(registry)
  }
  const remove = () => {
    registry.active.delete(position)
    update(registry)
  }
  onMounted(activate)
  onActivated(activate)
  onDeactivated(remove)
  onUnmounted(remove)
  watchEffect(() => {
    contribution = { ...toValue(head) }
    if (registry.active.has(position)) activate()
  })
}

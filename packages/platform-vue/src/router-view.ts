import {
  defineComponent,
  h,
  inject,
  KeepAlive,
  onBeforeUnmount,
  onErrorCaptured,
  Suspense,
  unref,
  type Component,
  type InjectionKey,
  type PropType,
  type VNode,
} from 'vue'
import { RouterView, useRoute, viewDepthKey, type RouteLocationNormalizedLoaded } from 'vue-router'

export const pagePending: InjectionKey<(id: symbol, busy: boolean) => void> = Symbol('pagePending')
const suspenseEvents = () => {
  const id = Symbol('page')
  const update = inject(pagePending, undefined)
  const finish = () => update?.(id, false)
  onBeforeUnmount(finish)
  onErrorCaptured(finish)
  return { suspensible: true, onPending: () => update?.(id, true), onResolve: finish }
}

export const captureLoaderResults: InjectionKey<() => () => void> = Symbol('captureLoaderResults')

type View = {
  Component: VNode | undefined
  route: RouteLocationNormalizedLoaded
}

type PageProps = {
  vnode: VNode
  retain?: () => void
}

const pageOptions = {
  props: {
    vnode: { type: Object as PropType<VNode>, required: true as const },
    retain: Function as PropType<() => void>,
  },
  setup(props: PageProps) {
    props.retain?.()
    return () => props.vnode
  },
}
const LayoutContent = defineComponent({
  props: { retain: Function as PropType<() => void> },
  setup(props, { slots }) {
    props.retain?.()
    return () => {
      const children = slots.default?.()
      return children?.length === 1 ? children[0] : children
    }
  },
})

const cacheName = 'GoSSRCachedPage'
const PageFrame = defineComponent(pageOptions)
const CachedPage = defineComponent({ ...pageOptions, name: cacheName })

// Layout associations are local to the page module, including in multi-app hosts.
const layouts = new WeakMap<Component, Component>()
export const bindLayout = (page: Component, layout: Component) => {
  layouts.set(page, layout)
  return page
}

export const Layout = defineComponent({
  inheritAttrs: false,
  setup(_, { slots }) {
    const route = useRoute()
    const depth = inject(viewDepthKey, 0)
    const events = suspenseEvents()
    const capture = inject(captureLoaderResults, undefined)
    return () => {
      const record = route.matched.slice(unref(depth)).find(r => r.components)
      const component = record?.components?.default
      const layout = component && layouts.get(component)
      if (!layout) {
        const children = slots.default?.()
        return children?.length === 1 ? children[0] : children
      }
      const retain = capture?.()
      const render = () => h(layout, null, { default: () => h(LayoutContent, { retain }, slots) })
      if (typeof window === 'undefined') return render()
      return h(Suspense, events, { default: render })
    }
  },
})

export const Page = defineComponent({
  inheritAttrs: false,
  setup(_, { attrs }) {
    const depth = inject(viewDepthKey, 0)
    const events = suspenseEvents()
    const capture = inject(captureLoaderResults, undefined)

    return () =>
      h(RouterView, attrs, {
        default: ({ Component, route }: View) => {
          if (!Component) return
          if (typeof window === 'undefined') return Component

          const record = route.matched.slice(unref(depth)).find(record => record.components)!
          const { key, keepAlive } = record.meta

          const location = key === 'path' || key === 'fullPath' ? route[key] : undefined
          const viewKey = JSON.stringify([record.name, location])

          // A layout may await before opening its slot, even across navigations.
          // Capture the current route's results before rendering the layout.
          const retain = capture?.()

          // Keep the cache mounted for both cached and uncached pages in this outlet.
          return h(
            KeepAlive,
            { include: cacheName },
            {
              default: () =>
                h(Suspense, events, {
                  default: () => h(keepAlive ? CachedPage : PageFrame, { vnode: Component, key: viewKey, retain }),
                }),
            },
          )
        },
      })
  },
})

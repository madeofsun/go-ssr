import { defineComponent, h, inject, KeepAlive, Suspense, unref, type Component, type PropType, type VNode } from 'vue'
import { RouterView, viewDepthKey, type RouteLocationNormalizedLoaded } from 'vue-router'

type View = {
  Component: VNode | undefined
  route: RouteLocationNormalizedLoaded
}

const pageOptions = {
  props: { vnode: { type: Object as PropType<VNode>, required: true as const } },
  setup: (props: { vnode: VNode }) => () => props.vnode,
}
const cacheName = 'GoSSRCachedPage'
const Page = defineComponent(pageOptions)
const CachedPage = defineComponent({ ...pageOptions, name: cacheName })

export const createPageView = (layouts: Record<string, Component>, ssr: boolean) =>
  defineComponent({
    inheritAttrs: false,
    setup(_, { attrs }) {
      const depth = inject(viewDepthKey, 0)

      return () =>
        h(RouterView, attrs, {
          default: ({ Component, route }: View) => {
            if (!Component) return

            const record = route.matched.slice(unref(depth)).find(record => record.components)!
            const { layout, key, keepAlive } = record.meta
            const Layout = typeof layout === 'string' ? layouts[layout] : undefined
            if (ssr) return Layout ? h(Layout, null, { default: () => Component }) : Component

            const location = key === 'path' || key === 'fullPath' ? route[key] : undefined
            const viewKey = JSON.stringify([record.name, location])
            // Keep the cache mounted for both cached and uncached pages in this outlet.
            const page = () =>
              h(
                KeepAlive,
                { include: cacheName },
                {
                  default: () =>
                    h(
                      Suspense,
                      { suspensible: true },
                      {
                        default: () => h(keepAlive ? CachedPage : Page, { vnode: Component, key: viewKey }),
                      },
                    ),
                },
              )

            if (!Layout) return page()
            return h(Suspense, null, { default: () => h(Layout, null, { default: page }) })
          },
        })
    },
  })

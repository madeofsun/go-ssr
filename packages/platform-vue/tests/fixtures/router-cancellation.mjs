// Run with Node and Vue Router alone to check whether the early navigation
// hooks are still needed. This deliberately fails on Vue Router 5.7.6.
import assert from 'node:assert/strict'
import { createSSRApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { DataLoaderPlugin, defineBasicLoader, reroute } from 'vue-router/experimental'

const started = Promise.withResolvers()
const release = Promise.withResolvers()
const useSlow = defineBasicLoader(async (_, { signal }) => {
  started.resolve()
  await release.promise
  if (!signal.aborted) reroute('/late')
})
const component = { render() {} }
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component },
    { path: '/slow', component, meta: { loaders: [useSlow] } },
    { path: '/late', component },
  ],
})
createSSRApp({}).use(DataLoaderPlugin, { router })

await router.push('/')
const pending = router.push('/slow')
await started.promise
await router.push('/')
release.resolve()
await pending
assert.equal(router.currentRoute.value.path, '/')

import { reroute } from 'vue-router/experimental'
import { defineColadaLoader } from 'vue-router/experimental/pinia-colada'
import { greeting, load } from '../core/greeting.go'

export const useFirst = defineColadaLoader(() => greeting('first'))
export const useSecond = defineColadaLoader(() => greeting('second'))
export const useBrowser = defineColadaLoader(() => greeting('browser'), { server: false })

export const useDerived = defineColadaLoader(to => ({
  key: ['derived', to.fullPath],
  query: async () => {
    const first = await useFirst()
    if (to.query.action === 'redirect') reroute('/Go')
    if (to.query.action === 'named') reroute({ name: 'greeting', params: { target: 'Vue' } })
    if (to.query.action === 'cancel') reroute(false)
    return load(first + '!')
  },
}))

import { definePlugin } from '@go-ssr/platform-vue'
import { allowSameOriginCredentials } from '@go-ssr/runtime/data'
import { loadSummary, loadTrend, updateWatchlist } from '../core/portfolio.go'

export default definePlugin({
  dependsOn: ['account'],
  setup(ctx) {
    if (!ctx.services.privateWatchlist) return
    allowSameOriginCredentials(loadSummary)
    allowSameOriginCredentials(loadTrend)
    allowSameOriginCredentials(updateWatchlist, { 'X-Dashboard-Action': 'watchlist' })
  },
})

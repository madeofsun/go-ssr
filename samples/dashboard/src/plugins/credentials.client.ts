import { definePlugin } from '@go-ssr/platform-vue'
import { loadSummary, loadTrend, updateWatchlist } from '../core/portfolio.go'

export default definePlugin({
  dependsOn: ['account'],
  setup(ctx) {
    if (!ctx.injections.privateWatchlist) return
    ctx.setRequestStrategy(({ endpoint, intent }) => {
      if (endpoint === updateWatchlist) {
        return { credentials: 'same-origin', headers: { 'X-Dashboard-Action': 'watchlist' } }
      }
      if (intent === 'Navigation' || endpoint === loadSummary || endpoint === loadTrend) {
        return { credentials: 'same-origin' }
      }
      return undefined
    })
  },
})

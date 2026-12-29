import { definePlugin } from '@go-ssr/platform-vue'
import { createPortfolioEdits } from '../core/portfolio.client'

export default definePlugin({
  setup() {
    return { provide: { trades: createPortfolioEdits() } }
  },
})

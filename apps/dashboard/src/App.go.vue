<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import ClientOnly from '@vue-go/runtime/ClientOnly.go.vue'
import Dashboard from './pages/Dashboard.go.vue'
import DashboardDialog from './components/DashboardDialog.vue'
import { usePortfolioStore } from './stores/portfolio.go'
import type { Order } from './core/portfolio.client'
import { usePortfolio } from './composables/usePortfolio.client'
import { useNavigation } from './composables/useNavigation.client'
import { useChartTooltip } from './composables/useChartTooltip.client'
import { download } from './utils/dashboard.client'

const props = defineProps<{ syncURL?: boolean }>()
const portfolio = usePortfolioStore()
const status = ref('')
const dialog = ref('')

const account = usePortfolio(status)
const nav = useNavigation(props.syncURL, account.reload)
const hover = useChartTooltip()
const ticker = ref(portfolio.model.positions[0]!.symbol)

const open = $clientOnly((name: string) => {
  portfolio.model.drawer = false
  if (name === 'notifications') portfolio.model.unread = false
  dialog.value = name
})

const openAsset = $clientOnly((symbol: string) => {
  if (!portfolio.model.positions.some(p => p.symbol === symbol)) return open('unavailable')
  ticker.value = symbol
  open('asset')
})

const trade = $clientOnly((order: Order) => {
  account.record(order)
  return nav.visit('Transactions')
})

const exportHoldings = $clientOnly(() => {
  void nav.visit('Holdings')
  download(portfolio)
})

const keys = $clientOnly((event: KeyboardEvent) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    open('search')
  }
  if (event.key === 'Escape') portfolio.model.drawer = false
})

const restore = $clientOnly(() => {
  dialog.value = ''
  nav.restore()
})

onMounted(() => {
  window.addEventListener('keydown', keys)
  if (props.syncURL) window.addEventListener('popstate', restore)
  watch(() => portfolio.model.positions, positions => {
    if (positions.some(p => p.symbol === ticker.value)) return
    ticker.value = positions[0]!.symbol
    if (dialog.value === 'asset' || dialog.value === 'trade') dialog.value = ''
  })
})
onUnmounted(() => {
  window.removeEventListener('keydown', keys)
  window.removeEventListener('popstate', restore)
})
</script>

<template>
  <div :data-refresh="status !== '' ? status : undefined" @pointermove="hover">
    <Dashboard
      @menu="portfolio.model.drawer = !portfolio.model.drawer"
      @navigate="nav.visit"
      @open="open"
      @asset="openAsset"
      @range="nav.selectRange"
      @privacy="nav.togglePrivacy"
      @compare="nav.compare"
      @clear-comparison="nav.clearComparison"
      @retry-chart="account.retryChart"
      @export="download(portfolio)"
    />
    <div v-if="status !== ''" class="data-status" role="status">
      <template v-if="status === 'failed'">
        Refresh failed. Showing previous data. <button @click="nav.reload">Retry</button>
      </template>
      <template v-else-if="status === 'chart'">Refreshing chart…</template>
      <template v-else>Refreshing portfolio…</template>
    </div>
    <ClientOnly v-if="dialog !== ''">
      <DashboardDialog
        v-model="dialog"
        v-model:ticker="ticker"
        @asset="openAsset"
        @filter="nav.filterBy"
        @privacy="nav.togglePrivacy"
        @export-holdings="exportHoldings"
        @toggle-watch="account.toggle"
        @trade="trade"
      />
    </ClientOnly>
  </div>
</template>

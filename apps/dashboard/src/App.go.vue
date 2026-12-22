<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import ClientOnly from '@vue-go/runtime/ClientOnly.go.vue'
import Dashboard from './pages/Dashboard.go.vue'
import DashboardDialog from './components/DashboardDialog.vue'
import type { Portfolio } from './core/portfolio.go'
import type { Order } from './core/portfolio.client'
import { usePortfolio } from './composables/usePortfolio.client'
import { useNavigation } from './composables/useNavigation.client'
import { useChartTooltip } from './composables/useChartTooltip.client'
import { download } from './utils/dashboard.client'

const props = defineProps<{ initialState: Portfolio; syncURL?: boolean }>()
const model = ref({ ...props.initialState })
const status = ref('')
const dialog = ref('')

const account$ = usePortfolio(model, status)
const nav$ = useNavigation(model, props.syncURL, account$.reload)
const hover$ = useChartTooltip(model)
const ticker$ = ref(model.value.positions[0]!.symbol)

function open$(name: string) {
  model.value.drawer = false
  if (name === 'notifications') model.value.unread = false
  dialog.value = name
}

function openAsset$(symbol: string) {
  if (!model.value.positions.some(p => p.symbol === symbol)) return open$('unavailable')
  ticker$.value = symbol
  open$('asset')
}

function trade$(order: Order) {
  account$.record(order)
  return nav$.visit('Transactions')
}

function exportHoldings$() {
  void nav$.visit('Holdings')
  download(model.value)
}

function keys$(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    open$('search')
  }
  if (event.key === 'Escape') model.value.drawer = false
}

function restore$() {
  dialog.value = ''
  nav$.restore()
}

onMounted(() => {
  window.addEventListener('keydown', keys$)
  if (props.syncURL) window.addEventListener('popstate', restore$)
  watch(() => model.value.positions, positions => {
    if (positions.some(p => p.symbol === ticker$.value)) return
    ticker$.value = positions[0]!.symbol
    if (dialog.value === 'asset' || dialog.value === 'trade') dialog.value = ''
  })
})
onUnmounted(() => {
  window.removeEventListener('keydown', keys$)
  window.removeEventListener('popstate', restore$)
})
</script>

<template>
  <div :data-refresh="status !== '' ? status : undefined" @pointermove="hover$">
    <Dashboard
      v-bind="model"
      @menu="model.drawer = !model.drawer"
      @navigate="nav$.visit"
      @open="open$"
      @asset="openAsset$"
      @range="nav$.selectRange"
      @privacy="nav$.togglePrivacy"
      @compare="nav$.compare"
      @clear-comparison="nav$.clearComparison"
      @retry-chart="account$.retryChart"
      @export="download(model)"
    />
    <div v-if="status !== ''" class="data-status" role="status">
      <template v-if="status === 'failed'">
        Refresh failed. Showing previous data. <button @click="nav$.reload">Retry</button>
      </template>
      <template v-else-if="status === 'chart'">Refreshing chart…</template>
      <template v-else>Refreshing portfolio…</template>
    </div>
    <ClientOnly v-if="dialog !== ''">
      <DashboardDialog
        v-model="dialog"
        v-model:ticker="ticker$"
        :portfolio="model"
        @asset="openAsset$"
        @filter="nav$.filterBy"
        @privacy="nav$.togglePrivacy"
        @export-holdings="exportHoldings$"
        @toggle-watch="account$.toggle"
        @trade="trade$"
      />
    </ClientOnly>
  </div>
</template>
